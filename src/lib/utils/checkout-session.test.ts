import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
	eventpublicticketsCheckoutSession,
	eventpublicguestGuestCheckoutSession,
	seriespassSeriesPassCheckoutSession
} from '$lib/api/generated/sdk.gen';
import {
	createCheckoutSession,
	createReservationRetry,
	resolveCheckoutUrl,
	CheckoutSessionError
} from './checkout-session';

vi.mock('$lib/api/generated/sdk.gen', () => ({
	eventpublicticketsCheckoutSession: vi.fn(),
	eventpublicguestGuestCheckoutSession: vi.fn(),
	seriespassSeriesPassCheckoutSession: vi.fn()
}));

type SessionOp = typeof eventpublicticketsCheckoutSession;

function mockResult(op: SessionOp, result: unknown) {
	vi.mocked(op).mockResolvedValue(result as Awaited<ReturnType<SessionOp>>);
}

const RESERVATION_ID = '3f9c2a34-9f14-4a7e-bc6e-0d5a8f6f0e11';

describe('createCheckoutSession', () => {
	beforeEach(() => {
		vi.clearAllMocks();
	});

	it('returns the checkout URL and hits the authed endpoint for kind=user', async () => {
		mockResult(eventpublicticketsCheckoutSession, {
			data: { checkout_url: 'https://stripe.test/s/abc' },
			error: undefined,
			response: { status: 200 }
		});
		const url = await createCheckoutSession('user', RESERVATION_ID);
		expect(url).toBe('https://stripe.test/s/abc');
		expect(eventpublicticketsCheckoutSession).toHaveBeenCalledWith({
			path: { reservation_id: RESERVATION_ID }
		});
		expect(eventpublicguestGuestCheckoutSession).not.toHaveBeenCalled();
		expect(seriespassSeriesPassCheckoutSession).not.toHaveBeenCalled();
	});

	it('routes kind=guest to the public endpoint', async () => {
		mockResult(eventpublicguestGuestCheckoutSession, {
			data: { checkout_url: 'https://stripe.test/s/guest' },
			error: undefined,
			response: { status: 200 }
		});
		await expect(createCheckoutSession('guest', RESERVATION_ID)).resolves.toBe(
			'https://stripe.test/s/guest'
		);
		expect(eventpublicguestGuestCheckoutSession).toHaveBeenCalledWith({
			path: { reservation_id: RESERVATION_ID }
		});
	});

	it('routes kind=series-pass to the series-pass endpoint', async () => {
		mockResult(seriespassSeriesPassCheckoutSession, {
			data: { checkout_url: 'https://stripe.test/s/pass' },
			error: undefined,
			response: { status: 200 }
		});
		await expect(createCheckoutSession('series-pass', RESERVATION_ID)).resolves.toBe(
			'https://stripe.test/s/pass'
		);
		expect(seriespassSeriesPassCheckoutSession).toHaveBeenCalledWith({
			path: { reservation_id: RESERVATION_ID }
		});
	});

	it('throws a retryable CheckoutSessionError on a server error', async () => {
		mockResult(eventpublicticketsCheckoutSession, {
			data: undefined,
			error: { detail: 'Stripe is down' },
			response: { status: 500 }
		});
		const error = await createCheckoutSession('user', RESERVATION_ID).catch((e) => e);
		expect(error).toBeInstanceOf(CheckoutSessionError);
		expect(error.reservationId).toBe(RESERVATION_ID);
		expect(error.expired).toBe(false);
		expect(error.message).toBe('Stripe is down');
	});

	it('marks a 404 as expired (reservation unknown or reclaimed)', async () => {
		mockResult(eventpublicticketsCheckoutSession, {
			data: undefined,
			error: { detail: 'No pending reservation found.' },
			response: { status: 404 }
		});
		const error = await createCheckoutSession('user', RESERVATION_ID).catch((e) => e);
		expect(error).toBeInstanceOf(CheckoutSessionError);
		expect(error.expired).toBe(true);
	});

	it('throws a retryable CheckoutSessionError when the request itself rejects', async () => {
		vi.mocked(eventpublicticketsCheckoutSession).mockRejectedValue(
			new TypeError('Failed to fetch')
		);
		const error = await createCheckoutSession('user', RESERVATION_ID).catch((e) => e);
		expect(error).toBeInstanceOf(CheckoutSessionError);
		expect(error.reservationId).toBe(RESERVATION_ID);
		expect(error.expired).toBe(false);
	});

	it('treats a 200 without a checkout_url as a failure', async () => {
		mockResult(eventpublicticketsCheckoutSession, {
			data: {},
			error: undefined,
			response: { status: 200 }
		});
		await expect(createCheckoutSession('user', RESERVATION_ID)).rejects.toBeInstanceOf(
			CheckoutSessionError
		);
	});
});

describe('resolveCheckoutUrl', () => {
	beforeEach(() => {
		vi.clearAllMocks();
	});

	it('passes through a checkout_url already present on the reserve response', async () => {
		const url = await resolveCheckoutUrl(
			{ checkout_url: 'https://stripe.test/s/legacy', reservation_id: null },
			'user'
		);
		expect(url).toBe('https://stripe.test/s/legacy');
		expect(eventpublicticketsCheckoutSession).not.toHaveBeenCalled();
	});

	it('chains the session call when requires_payment is set', async () => {
		mockResult(eventpublicticketsCheckoutSession, {
			data: { checkout_url: 'https://stripe.test/s/chained' },
			error: undefined,
			response: { status: 200 }
		});
		const url = await resolveCheckoutUrl(
			{ checkout_url: null, reservation_id: RESERVATION_ID, requires_payment: true },
			'user'
		);
		expect(url).toBe('https://stripe.test/s/chained');
	});

	it('returns null for completed free/offline results', async () => {
		const url = await resolveCheckoutUrl(
			{ checkout_url: null, reservation_id: null, requires_payment: false },
			'user'
		);
		expect(url).toBeNull();
		expect(eventpublicticketsCheckoutSession).not.toHaveBeenCalled();
	});

	it('propagates CheckoutSessionError from the chained call', async () => {
		mockResult(eventpublicticketsCheckoutSession, {
			data: undefined,
			error: { detail: 'boom' },
			response: { status: 500 }
		});
		await expect(
			resolveCheckoutUrl(
				{ checkout_url: null, reservation_id: RESERVATION_ID, requires_payment: true },
				'user'
			)
		).rejects.toBeInstanceOf(CheckoutSessionError);
	});
});

describe('createReservationRetry', () => {
	const FINGERPRINT = JSON.stringify({ tierId: 'tier-1', tickets: [{ guest_name: 'A' }] });

	beforeEach(() => {
		vi.clearAllMocks();
	});

	it('returns null when nothing is held', async () => {
		const retry = createReservationRetry('user');
		await expect(retry.resume(FINGERPRINT)).resolves.toBeNull();
		expect(eventpublicticketsCheckoutSession).not.toHaveBeenCalled();
	});

	it('resumes an identical purchase with only the session call, then clears', async () => {
		mockResult(eventpublicticketsCheckoutSession, {
			data: { checkout_url: 'https://stripe.test/s/resumed' },
			error: undefined,
			response: { status: 200 }
		});
		const retry = createReservationRetry('user');
		retry.remember(RESERVATION_ID, FINGERPRINT);
		await expect(retry.resume(FINGERPRINT)).resolves.toBe('https://stripe.test/s/resumed');
		expect(eventpublicticketsCheckoutSession).toHaveBeenCalledWith({
			path: { reservation_id: RESERVATION_ID }
		});
		// Consumed: a later purchase must reserve afresh.
		await expect(retry.resume(FINGERPRINT)).resolves.toBeNull();
		expect(eventpublicticketsCheckoutSession).toHaveBeenCalledTimes(1);
	});

	it('drops the handle when the purchase parameters changed', async () => {
		const retry = createReservationRetry('user');
		retry.remember(RESERVATION_ID, FINGERPRINT);
		const changed = JSON.stringify({ tierId: 'tier-1', tickets: [{ guest_name: 'B' }] });
		await expect(retry.resume(changed)).resolves.toBeNull();
		expect(eventpublicticketsCheckoutSession).not.toHaveBeenCalled();
		// Dropped entirely — even the original fingerprint no longer resumes.
		await expect(retry.resume(FINGERPRINT)).resolves.toBeNull();
	});

	it('falls back to a fresh reserve when the reservation expired (404)', async () => {
		mockResult(eventpublicticketsCheckoutSession, {
			data: undefined,
			error: { detail: 'No pending reservation found.' },
			response: { status: 404 }
		});
		const retry = createReservationRetry('user');
		retry.remember(RESERVATION_ID, FINGERPRINT);
		await expect(retry.resume(FINGERPRINT)).resolves.toBeNull();
		await expect(retry.resume(FINGERPRINT)).resolves.toBeNull();
		expect(eventpublicticketsCheckoutSession).toHaveBeenCalledTimes(1);
	});

	it('keeps the handle across retryable failures so the next attempt retries the session', async () => {
		vi.mocked(eventpublicticketsCheckoutSession)
			.mockResolvedValueOnce({
				data: undefined,
				error: { detail: 'Stripe is down' },
				response: { status: 500 }
			} as Awaited<ReturnType<SessionOp>>)
			.mockResolvedValueOnce({
				data: { checkout_url: 'https://stripe.test/s/second-try' },
				error: undefined,
				response: { status: 200 }
			} as Awaited<ReturnType<SessionOp>>);
		const retry = createReservationRetry('user');
		retry.remember(RESERVATION_ID, FINGERPRINT);
		await expect(retry.resume(FINGERPRINT)).rejects.toBeInstanceOf(CheckoutSessionError);
		await expect(retry.resume(FINGERPRINT)).resolves.toBe('https://stripe.test/s/second-try');
		expect(eventpublicticketsCheckoutSession).toHaveBeenCalledTimes(2);
	});

	it('wouldResume peeks without network and without consuming or dropping the handle', async () => {
		const retry = createReservationRetry('user');
		expect(retry.wouldResume(FINGERPRINT)).toBe(false);
		retry.remember(RESERVATION_ID, FINGERPRINT);
		expect(retry.wouldResume(FINGERPRINT)).toBe(true);
		// A mismatch reports false but (unlike resume) keeps the handle.
		const changed = JSON.stringify({ tierId: 'tier-2', tickets: [{ guest_name: 'A' }] });
		expect(retry.wouldResume(changed)).toBe(false);
		expect(retry.wouldResume(FINGERPRINT)).toBe(true);
		expect(eventpublicticketsCheckoutSession).not.toHaveBeenCalled();
		// The handle is still resumable afterwards; only resume consumes it.
		mockResult(eventpublicticketsCheckoutSession, {
			data: { checkout_url: 'https://stripe.test/s/peeked' },
			error: undefined,
			response: { status: 200 }
		});
		await expect(retry.resume(FINGERPRINT)).resolves.toBe('https://stripe.test/s/peeked');
		expect(retry.wouldResume(FINGERPRINT)).toBe(false);
	});

	it('wouldResume goes false after clear()', () => {
		const retry = createReservationRetry('user');
		retry.remember(RESERVATION_ID, FINGERPRINT);
		retry.clear();
		expect(retry.wouldResume(FINGERPRINT)).toBe(false);
	});

	it('clear() drops the handle', async () => {
		const retry = createReservationRetry('guest');
		retry.remember(RESERVATION_ID, FINGERPRINT);
		retry.clear();
		await expect(retry.resume(FINGERPRINT)).resolves.toBeNull();
		expect(eventpublicguestGuestCheckoutSession).not.toHaveBeenCalled();
	});
});

describe('a held reservation with checkbox answers', () => {
	const answers = { event: { e1: true }, tiers: {} };
	const ok = { data: { checkout_url: 'https://stripe.test/s/abc' }, response: { status: 200 } };
	const gone = { error: { detail: 'gone' }, response: { status: 404 } };

	beforeEach(() => {
		vi.clearAllMocks();
	});

	function held(withAnswers = true) {
		const hooks = { onLockChange: vi.fn(), onReleased: vi.fn() };
		const retry = createReservationRetry('user', hooks);
		retry.remember(RESERVATION_ID, 'fp', withAnswers ? answers : undefined);
		return { retry, hooks };
	}

	it('keeps the handle and the lock after a resume, for the way back from Stripe', async () => {
		mockResult(eventpublicticketsCheckoutSession, ok);
		const { retry, hooks } = held();
		await retry.resume('fp');
		expect(retry.wouldResume('fp')).toBe(true);
		expect(hooks.onLockChange).toHaveBeenLastCalledWith(answers);
		expect(hooks.onReleased).not.toHaveBeenCalled();
	});

	it('drops the handle after a resume when there are no answers, as before', async () => {
		mockResult(eventpublicticketsCheckoutSession, ok);
		const { retry } = held(false);
		await retry.resume('fp');
		expect(retry.wouldResume('fp')).toBe(false);
	});

	it('does not ask for a new reservation when the handle goes away during the call', async () => {
		const retry = createReservationRetry('user', {});
		retry.remember('res-1', 'fp', { event: { rules: true }, tiers: {} });
		let answer: (value: unknown) => void = () => undefined;
		vi.mocked(eventpublicticketsCheckoutSession).mockReturnValue(
			new Promise((resolve) => (answer = resolve)) as never
		);
		const resumed = retry.resume('fp');
		retry.release();
		answer(gone);

		await expect(resumed).rejects.toMatchObject({ expired: true });
	});

	it('releases on a 404, and does not ask for a new reservation with the old ticks', async () => {
		mockResult(eventpublicticketsCheckoutSession, gone);
		const { retry, hooks } = held();
		await expect(retry.resume('fp')).rejects.toMatchObject({ expired: true });
		expect(hooks.onLockChange).toHaveBeenLastCalledWith(null);
		expect(hooks.onReleased).toHaveBeenCalledWith(answers);
	});

	it('stays locked on a failure that can be retried', async () => {
		mockResult(eventpublicticketsCheckoutSession, {
			error: { detail: 'later' },
			response: { status: 500 }
		});
		const { retry, hooks } = held();
		await expect(retry.resume('fp')).rejects.toThrow(CheckoutSessionError);
		expect(hooks.onLockChange).toHaveBeenCalledTimes(1);
	});

	it('keeps the handle and the lock when other parameters do not resume it', async () => {
		const { retry, hooks } = held();
		await expect(retry.resume('other')).resolves.toBeNull();
		expect(retry.wouldResume('fp')).toBe(true);
		expect(hooks.onLockChange).toHaveBeenCalledTimes(1);
		expect(hooks.onReleased).not.toHaveBeenCalled();
	});

	it('unlocks without a release when a new reservation replaces it', () => {
		const { retry, hooks } = held();
		retry.remember('new-reservation', 'other');
		expect(retry.wouldResume('fp')).toBe(false);
		expect(hooks.onLockChange).toHaveBeenLastCalledWith(null);
		expect(hooks.onReleased).not.toHaveBeenCalled();
	});

	it('drops a handle without answers when other parameters come, as before', async () => {
		const { retry } = held(false);
		await expect(retry.resume('other')).resolves.toBeNull();
		expect(retry.wouldResume('fp')).toBe(false);
	});
});
