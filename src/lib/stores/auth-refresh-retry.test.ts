import { describe, it, expect, vi } from 'vitest';
import {
	RefreshMalformedError,
	RefreshNetworkError,
	RefreshResponseError,
	RefreshRetry,
	STALLED_RESUME_GAP_MS,
	isCapacityRefreshError,
	isTransientRefreshError,
	isRefusedRefresh,
	fetchRefreshedAccessToken,
	switchesIdentity,
	isFetchBlocked,
	responseAfterFailedRefresh
} from './auth-refresh-retry';

describe('isFetchBlocked (#1496)', () => {
	it('sees a blocked request through the refresh wrapper', () => {
		expect(isFetchBlocked(new RefreshNetworkError(new TypeError('Failed to fetch')))).toBe(true);
	});

	it('still sees a bare blocked request', () => {
		expect(isFetchBlocked(new TypeError('Failed to fetch'))).toBe(true);
	});

	it('ignores other failures', () => {
		expect(isFetchBlocked(new RefreshNetworkError(new TypeError('network error')))).toBe(false);
		expect(isFetchBlocked(new RefreshResponseError(502))).toBe(false);
		expect(isFetchBlocked(new Error('Failed to fetch'))).toBe(false);
	});
});

describe('responseAfterFailedRefresh (#1496, #1500)', () => {
	const original = new Response(null, { status: 401 });

	it('answers 503 while the session is alive, so the caller treats it as transient', () => {
		expect(responseAfterFailedRefresh(true, original).status).toBe(503);
	});

	it('keeps the original 401 once the session is gone', () => {
		expect(responseAfterFailedRefresh(false, original)).toBe(original);
	});
});

describe('isCapacityRefreshError (#1500)', () => {
	it.each([429, 502, 503, 504])('treats a %i as capacity (retried without a limit)', (status) => {
		expect(isCapacityRefreshError(new RefreshResponseError(status))).toBe(true);
	});

	it('treats no response as capacity', () => {
		expect(isCapacityRefreshError(new RefreshNetworkError(new TypeError('x')))).toBe(true);
	});

	it.each([500, 501, 401])('does not treat a %i as capacity', (status) => {
		expect(isCapacityRefreshError(new RefreshResponseError(status))).toBe(false);
	});
});

describe('RefreshRetry.schedule (#1496)', () => {
	it('keeps a queued retry when more callers fail, so the ladder does not climb per caller', async () => {
		vi.useFakeTimers();
		const refresh = vi.fn(async () => undefined);
		const retry = new RefreshRetry({ refresh, shouldRefreshOnWake: () => false });

		retry.schedule(); // first rung: 2 s
		retry.schedule(); // a second failing caller
		await vi.advanceTimersByTimeAsync(2_100);

		expect(refresh).toHaveBeenCalledTimes(1);
		retry.cancel();
		vi.useRealTimers();
	});
});

describe('RefreshRetry.resume (#1500)', () => {
	it('resumes a stalled refresh at most once per gap, however many callers ask', async () => {
		vi.useFakeTimers();
		const refresh = vi.fn(async () => undefined);
		const retry = new RefreshRetry({ refresh, shouldRefreshOnWake: () => false });
		const serverError = new RefreshResponseError(500);
		for (let i = 0; i < 3; i++) {
			if (i > 0) await vi.advanceTimersByTimeAsync(60_000); // the scheduled retry fires
			expect(retry.handleFailure(serverError)).toBe(true); // ...and fails again
		}
		expect(retry.stalled).toBe(true);
		refresh.mockClear();

		for (let i = 0; i < 20; i++) retry.resume(); // a burst of 401s right after the stall
		expect(refresh).not.toHaveBeenCalled();

		// The request is kept: one run when the gap ends, not one per caller.
		await vi.advanceTimersByTimeAsync(STALLED_RESUME_GAP_MS);
		expect(refresh).toHaveBeenCalledTimes(1);
		retry.cancel();
		vi.useRealTimers();
	});
});

describe('RefreshRetry stall streak (#1515)', () => {
	it('stalls only after non-capacity failures in a row: a capacity failure breaks the streak', async () => {
		vi.useFakeTimers();
		const retry = new RefreshRetry({
			refresh: async () => undefined,
			shouldRefreshOnWake: () => false
		});
		const failures = [
			new RefreshMalformedError(),
			new RefreshMalformedError(),
			new RefreshResponseError(503),
			new RefreshMalformedError()
		];
		for (const [i, failure] of failures.entries()) {
			if (i > 0) await vi.advanceTimersByTimeAsync(60_000); // the scheduled retry fires
			retry.handleFailure(failure);
		}
		expect(retry.stalled).toBe(false);

		for (let i = 0; i < 2; i++) {
			await vi.advanceTimersByTimeAsync(60_000);
			retry.handleFailure(new RefreshMalformedError());
		}
		expect(retry.stalled).toBe(true); // three in a row
		retry.cancel();
		vi.useRealTimers();
	});

	it("breaks the streak with another caller's capacity failure while a retry is queued", async () => {
		vi.useFakeTimers();
		const retry = new RefreshRetry({
			refresh: async () => undefined,
			shouldRefreshOnWake: () => false
		});
		retry.handleFailure(new RefreshMalformedError());
		await vi.advanceTimersByTimeAsync(60_000);
		retry.handleFailure(new RefreshMalformedError()); // a retry is queued now
		retry.handleFailure(new RefreshResponseError(503)); // the token timer's own renewal
		await vi.advanceTimersByTimeAsync(60_000);
		retry.handleFailure(new RefreshMalformedError());

		expect(retry.stalled).toBe(false); // one non-capacity failure since the 503
		retry.cancel();
		vi.useRealTimers();
	});
});

describe('RefreshRetry.resume result (#1514)', () => {
	async function stalledRetry(refresh: () => Promise<void>): Promise<RefreshRetry> {
		const retry = new RefreshRetry({ refresh, shouldRefreshOnWake: () => false });
		const serverError = new RefreshResponseError(500);
		for (let i = 0; i < 3; i++) {
			if (i > 0) await vi.advanceTimersByTimeAsync(60_000);
			retry.handleFailure(serverError);
		}
		return retry;
	}

	it('reports a run started at once, and a throttled resume as deferred', async () => {
		vi.useFakeTimers();
		const refresh = vi.fn(async () => undefined);
		const retry = await stalledRetry(refresh);
		refresh.mockClear();

		expect(retry.resume()).toBe(false); // inside the gap: deferred
		retry.cancel();
		const again = await stalledRetry(refresh);
		await vi.advanceTimersByTimeAsync(STALLED_RESUME_GAP_MS);
		refresh.mockClear();
		expect(again.resume()).toBe(true); // gap over: runs now
		expect(refresh).toHaveBeenCalledTimes(1);
		again.cancel();
		vi.useRealTimers();
	});

	it('reports false when nothing is stalled', () => {
		const retry = new RefreshRetry({
			refresh: async () => undefined,
			shouldRefreshOnWake: () => false
		});
		expect(retry.resume()).toBe(false);
	});
});

// #1515: only a confirmed 401 ends a session; any other failed answer is transient.
describe('refresh failure classification (#1515)', () => {
	function stubFetch(response: Response): void {
		vi.stubGlobal(
			'fetch',
			vi.fn(async () => response)
		);
	}

	it.each([
		['a tokenless 200', () => new Response('{}', { status: 200 })],
		['a non-JSON 200', () => new Response('<html>', { status: 200 })],
		['a 403', () => new Response('no', { status: 403 })],
		['a 404', () => new Response('no', { status: 404 })]
	])('treats %s as transient, not as a refused session', async (_label, make) => {
		stubFetch(make());
		const error = await fetchRefreshedAccessToken().catch((e: unknown) => e);
		vi.unstubAllGlobals();

		expect(isTransientRefreshError(error)).toBe(true);
		expect(isRefusedRefresh(error)).toBe(false);
		expect(isCapacityRefreshError(error)).toBe(false); // stalls after a few, no storm
	});

	it('keeps a 401 definitive when its body breaks off (the status is the answer)', async () => {
		vi.useFakeTimers();
		const broken = (status: number): Response => {
			const response = new Response('{"message":', { status });
			vi.spyOn(response, 'text').mockRejectedValue(new TypeError('network error'));
			return response;
		};
		vi.stubGlobal(
			'fetch',
			vi.fn(async () => broken(401))
		);
		const pending = fetchRefreshedAccessToken().catch((e: unknown) => e);
		await vi.advanceTimersByTimeAsync(1_000); // the heal retry
		const error = await pending;
		vi.unstubAllGlobals();
		vi.useRealTimers();

		expect(isRefusedRefresh(error)).toBe(true);
	});

	it('keeps a 200 whose body breaks off a network failure (the token was in it)', async () => {
		const response = new Response('{"access":', { status: 200 });
		vi.spyOn(response, 'text').mockRejectedValue(new TypeError('network error'));
		vi.stubGlobal(
			'fetch',
			vi.fn(async () => response)
		);
		const error = await fetchRefreshedAccessToken().catch((e: unknown) => e);
		vi.unstubAllGlobals();

		expect(error).toBeInstanceOf(RefreshNetworkError);
	});

	it('keeps a 401 definitive', () => {
		expect(isTransientRefreshError(new RefreshResponseError(401))).toBe(false);
		expect(isRefusedRefresh(new RefreshResponseError(401))).toBe(true);
	});

	it('keeps an unknown error (a bug) definitive', () => {
		expect(isTransientRefreshError(new Error('boom'))).toBe(false);
	});
});

describe('switchesIdentity', () => {
	const jwt = (claims: Record<string, unknown>): string =>
		`h.${btoa(JSON.stringify({ exp: 9_999_999_999, ...claims }))}.s`;

	it('is a switch when the refreshed token is another user', () => {
		expect(switchesIdentity(jwt({ user_id: 'a' }), 'a', jwt({ user_id: 'b' }))).toBe(true);
	});

	it('is a switch when only the loaded profile is another user', () => {
		expect(switchesIdentity(null, 'a', jwt({ user_id: 'b' }))).toBe(true);
	});

	it('is not a switch for the same user', () => {
		expect(switchesIdentity(jwt({ user_id: 'a', jti: '1' }), 'a', jwt({ user_id: 'a' }))).toBe(
			false
		);
	});

	it('fails safe: a known identity followed by an unreadable one is a switch', () => {
		expect(switchesIdentity(jwt({ user_id: 'a' }), 'a', jwt({ user_id: 42 }))).toBe(true);
		expect(switchesIdentity('not-a-jwt', undefined, jwt({ user_id: 'b' }))).toBe(true);
	});

	it('is not a switch when neither token has a readable identity (no reload loop)', () => {
		expect(switchesIdentity(jwt({ user_id: 42 }), 'a', jwt({ user_id: 42, jti: '2' }))).toBe(false);
	});

	it('reads the user id the same way as the fingerprint (empty user_id falls back to sub)', () => {
		const prev = jwt({ user_id: '', sub: 'a' });
		expect(switchesIdentity(prev, 'a', jwt({ user_id: '', sub: 'a', jti: '2' }))).toBe(false);
	});
});
