import { describe, it, expect, vi, beforeEach } from 'vitest';

const sdk = vi.hoisted(() => ({
	eventpublicdiscoveryGetEventTokenDetails: vi.fn(),
	eventpublicdetailsGetEvent: vi.fn()
}));
vi.mock('$lib/api/generated/sdk.gen', () => sdk);
vi.mock('$app/server', () => ({ getRequestEvent: vi.fn() }));
vi.mock('$lib/server/features', () => ({ getTurnstileSiteKey: vi.fn(async () => 'site-key') }));

import { load } from './+page.server';

const cookieJar = new Map<string, string>();
const cookies = {
	get: vi.fn((name: string) => cookieJar.get(name)),
	delete: vi.fn((name: string) => {
		cookieJar.delete(name);
	})
};

function args(search: string) {
	return {
		cookies,
		params: { token_id: 'tok1' },
		url: new URL(`http://localhost/join/event/tok1${search}`),
		fetch: vi.fn()
	} as unknown as Parameters<typeof load>[0];
}

async function thrown(search: string): Promise<{ status: number; location?: string }> {
	try {
		await load(args(search));
	} catch (err) {
		return err as { status: number; location?: string };
	}
	throw new Error('load() did not throw');
}

beforeEach(() => {
	cookieJar.clear();
	cookies.get.mockClear();
	cookies.delete.mockClear();
});

describe('join/event load, unknown token', () => {
	beforeEach(() => {
		sdk.eventpublicdiscoveryGetEventTokenDetails.mockReset();
		sdk.eventpublicdiscoveryGetEventTokenDetails.mockResolvedValue({
			error: { detail: 'Not found' },
			data: undefined,
			response: { status: 404 }
		});
	});

	it('sends the user to a safe returnUrl instead of a 404', async () => {
		const err = await thrown(`?returnUrl=${encodeURIComponent('/org/acme?ot=x')}`);
		expect(err.status).toBe(303);
		expect(err.location).toBe('/org/acme?ot=x');
	});

	it.each(['//evil.example', 'https://evil.example', ''])(
		'still answers 404 for returnUrl %j',
		async (raw) => {
			const err = await thrown(raw ? `?returnUrl=${encodeURIComponent(raw)}` : '');
			expect(err.status).toBe(404);
		}
	);

	it('keeps a transient upstream failure as 503, even with a returnUrl', async () => {
		sdk.eventpublicdiscoveryGetEventTokenDetails.mockResolvedValue({
			error: { detail: 'x' },
			data: undefined,
			response: { status: 503, headers: new Headers() }
		});
		const err = await thrown(`?returnUrl=${encodeURIComponent('/org/acme')}`);
		expect(err.status).toBe(503);
	});
});

describe('join/event load, answer after an ended link (#1597)', () => {
	const visible = { can_attend_without_login: true, requires_ticket: false };

	it.each([
		['a hidden event', { error: { detail: 'Not found' } }, 'e1'],
		['a visible event with guest RSVPs', { data: visible }, 'e1'],
		[
			'a visible event that needs a login',
			{ data: { ...visible, can_attend_without_login: false } },
			null
		],
		['a visible event with tickets', { data: { ...visible, requires_ticket: true } }, null]
	])('for %s', async (_name, event, expected) => {
		sdk.eventpublicdiscoveryGetEventTokenDetails.mockResolvedValue({
			error: { reason: 'expired', event_id: 'e1' },
			response: { status: 410 }
		});
		sdk.eventpublicdetailsGetEvent.mockReset();
		sdk.eventpublicdetailsGetEvent.mockResolvedValue(event);
		expect(await load(args(''))).toMatchObject({ answerEventId: expected });
		// Without the link: only an event that is visible by itself counts.
		expect(sdk.eventpublicdetailsGetEvent.mock.calls[0][0]).not.toHaveProperty('headers');
	});

	it('keeps the form when the event lookup fails', async () => {
		sdk.eventpublicdiscoveryGetEventTokenDetails.mockResolvedValue({
			error: { reason: 'expired', event_id: 'e1' },
			response: { status: 410 }
		});
		sdk.eventpublicdetailsGetEvent.mockRejectedValue(new TypeError('fetch failed'));
		expect(await load(args(''))).toMatchObject({ answerEventId: 'e1' });
	});
});

describe('join/event load, pending cookie', () => {
	const COOKIE = 'pending_event_token';

	it('deletes the cookie of the same token after a live token renders', async () => {
		cookieJar.set(COOKIE, 'tok1');
		sdk.eventpublicdiscoveryGetEventTokenDetails.mockResolvedValue({
			data: { id: 'tok1', event: 'e1' },
			response: { status: 200 }
		});
		await load(args(''));
		expect(cookies.delete).toHaveBeenCalledWith(
			COOKIE,
			expect.objectContaining({ path: '/', httpOnly: true })
		);
	});

	it('deletes it on a rejection (410) and on the unknown-token redirect', async () => {
		cookieJar.set(COOKIE, 'tok1');
		sdk.eventpublicdiscoveryGetEventTokenDetails.mockResolvedValue({
			error: { reason: 'expired' },
			response: { status: 410 }
		});
		// The rejection page lets a guest change an answer, so it needs the site key (#1597).
		expect(await load(args(''))).toMatchObject({ turnstileSiteKey: 'site-key' });
		expect(cookieJar.has(COOKIE)).toBe(false);

		cookieJar.set(COOKIE, 'tok1');
		sdk.eventpublicdiscoveryGetEventTokenDetails.mockResolvedValue({
			error: { detail: 'Not found' },
			response: { status: 404 }
		});
		await thrown(`?returnUrl=${encodeURIComponent('/org/acme')}`);
		expect(cookieJar.has(COOKIE)).toBe(false);
	});

	it('keeps the cookie of another token', async () => {
		cookieJar.set(COOKIE, 'other');
		sdk.eventpublicdiscoveryGetEventTokenDetails.mockResolvedValue({
			data: { id: 'tok1', event: 'e1' },
			response: { status: 200 }
		});
		await load(args(''));
		expect(cookies.delete).not.toHaveBeenCalled();
		expect(cookieJar.get(COOKIE)).toBe('other');
	});

	it('keeps the cookie on a transient upstream error', async () => {
		cookieJar.set(COOKIE, 'tok1');
		sdk.eventpublicdiscoveryGetEventTokenDetails.mockResolvedValue({
			error: { detail: 'x' },
			response: { status: 503, headers: new Headers() }
		});
		const err = await thrown('');
		expect(err.status).toBe(503);
		expect(cookies.delete).not.toHaveBeenCalled();
	});

	it('keeps the cookie when the lookup gets no response (connection failure)', async () => {
		cookieJar.set(COOKIE, 'tok1');
		sdk.eventpublicdiscoveryGetEventTokenDetails.mockResolvedValue({
			error: new TypeError('fetch failed'),
			data: undefined,
			response: undefined
		});
		const err = await thrown(`?returnUrl=${encodeURIComponent('/org/acme')}`);
		expect(err.status).toBe(503);
		expect(cookies.delete).not.toHaveBeenCalled();
		expect(cookieJar.get(COOKIE)).toBe('tok1');
	});

	it('keeps the cookie when a 2xx body cannot be read', async () => {
		cookieJar.set(COOKIE, 'tok1');
		sdk.eventpublicdiscoveryGetEventTokenDetails.mockResolvedValue({
			error: new TypeError('terminated'),
			data: undefined,
			response: new Response(null, { status: 200 })
		});
		const err = await thrown(`?returnUrl=${encodeURIComponent('/org/acme')}`);
		expect(err.status).toBe(503);
		expect(cookies.delete).not.toHaveBeenCalled();
		expect(cookieJar.get(COOKIE)).toBe('tok1');
	});
});
