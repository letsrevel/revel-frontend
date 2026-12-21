import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { RefreshNetworkError, RefreshResponseError } from '$lib/stores/auth-refresh-retry';
import type { RenewResult } from '$lib/stores/auth.svelte';

// The real interceptors of client.ts, with the store reduced to what they read.
const store = vi.hoisted(() => ({
	accessToken: 'expired-token' as string | null,
	isAuthenticated: true,
	refreshRetryPending: false,
	refreshStalled: false,
	isImpersonated: false,
	sessionGeneration: 1,
	sessionAlive: true,
	waitForAuthReady: vi.fn(async () => undefined),
	resumeStalledRefresh: vi.fn<() => boolean>(() => false),
	renewAccessToken: vi.fn<() => Promise<RenewResult>>()
}));

const RENEWED: RenewResult = { hydrated: Promise.resolve() };
vi.mock('$lib/stores/auth.svelte', () => ({ authStore: store }));

import { accountMe, accountUpdateProfile } from './client';

const fetchMock = vi.fn<typeof fetch>();

/** A JWT-shaped token for `userId` (the interceptor reads the identity claims). */
function jwtFor(userId: string, extra: Record<string, unknown> = {}): string {
	return `h.${btoa(JSON.stringify({ user_id: userId, exp: 9_999_999_999, ...extra }))}.s`;
}

beforeEach(() => {
	fetchMock.mockReset();
	vi.stubGlobal('fetch', fetchMock);
	fetchMock.mockImplementation(async () => new Response(null, { status: 401 }));
	store.accessToken = 'expired-token';
	store.refreshRetryPending = false;
	store.refreshStalled = false;
	store.sessionGeneration = 1;
	store.sessionAlive = true;
	store.renewAccessToken.mockReset();
});

afterEach(() => vi.unstubAllGlobals());

// #1496: a 401 whose token refresh then fails transiently must not look like a lost
// session to the caller (hydration would log out on a 401).
describe('API client 401 interceptor after a failed refresh', () => {
	it('answers 503 when the refresh failed transiently', async () => {
		store.renewAccessToken.mockRejectedValueOnce(
			new RefreshNetworkError(new TypeError('Failed to fetch'))
		);

		const { response } = await accountMe();

		expect(response?.status).toBe(503);
	});

	it('keeps the 401 when the refresh was rejected', async () => {
		store.renewAccessToken.mockImplementationOnce(async () => {
			store.sessionAlive = false; // the store logged out
			throw new RefreshResponseError(401);
		});

		const { response } = await accountMe();

		expect(response?.status).toBe(401);
	});

	it('does not start another refresh while a retry is queued', async () => {
		store.refreshRetryPending = true;

		const { response } = await accountMe();

		expect(response?.status).toBe(503);
		expect(store.renewAccessToken).not.toHaveBeenCalled();
	});

	it('never replays a call under a token that took over meanwhile', async () => {
		store.renewAccessToken.mockImplementationOnce(async () => {
			store.accessToken = 'other-identity-token'; // login or swap landed meanwhile
			store.sessionGeneration = 2;
			throw new RefreshNetworkError(new TypeError('Failed to fetch'));
		});

		const { response } = await accountMe();

		expect(response?.status).toBe(503);
		expect(fetchMock).toHaveBeenCalledTimes(1);
	});

	it('does not replay a call when the refresh lands on another identity (session swap)', async () => {
		store.accessToken = jwtFor('user-a');
		store.renewAccessToken.mockImplementationOnce(async () => {
			store.accessToken = jwtFor('user-b'); // impersonation started meanwhile
			return RENEWED;
		});

		const { response } = await accountMe();

		expect(response?.status).toBe(401);
		expect(fetchMock).toHaveBeenCalledTimes(1);
	});

	it('does not replay a call when impersonation started for the same user id', async () => {
		store.accessToken = jwtFor('user-a');
		store.renewAccessToken.mockImplementationOnce(async () => {
			store.accessToken = jwtFor('user-a', { is_impersonated: true, impersonated_by_id: 'admin' });
			return RENEWED;
		});

		const { response } = await accountMe();

		expect(response?.status).toBe(401);
		expect(fetchMock).toHaveBeenCalledTimes(1);
	});

	it('replays the call with the new token of the same identity', async () => {
		store.accessToken = jwtFor('user-a');
		const renewed = jwtFor('user-a', { jti: 'new' });
		store.renewAccessToken.mockImplementationOnce(async () => {
			store.accessToken = renewed;
			return RENEWED;
		});
		fetchMock
			.mockResolvedValueOnce(new Response(null, { status: 401 }))
			.mockResolvedValueOnce(Response.json({ id: 'user-a' }));

		const { response } = await accountMe();

		expect(response?.status).toBe(200);
		expect((fetchMock.mock.calls[1][0] as Request).headers.get('Authorization')).toBe(
			`Bearer ${renewed}`
		);
	});

	it('does not replay a call that went out without a token', async () => {
		store.accessToken = null; // sent header-less; the store still counts as signed in
		store.renewAccessToken.mockImplementationOnce(async () => {
			store.accessToken = jwtFor('user-b');
			return RENEWED;
		});

		const { response } = await accountMe();

		expect(response?.status).toBe(401);
		expect(fetchMock).toHaveBeenCalledTimes(1);
	});

	it('checks each queued call against its own token, not only the first one', async () => {
		const tokenA = jwtFor('user-a');
		const tokenB = jwtFor('user-b');
		const renewedB = jwtFor('user-b', { jti: 'new' });
		let releaseA = (): void => undefined;
		fetchMock
			.mockImplementation(async () => Response.json({ ok: true })) // replays succeed
			.mockImplementationOnce(
				() =>
					new Promise<Response>((resolve) => {
						releaseA = () => resolve(new Response(null, { status: 401 }));
					})
			)
			.mockImplementationOnce(async () => new Response(null, { status: 401 }));
		let releaseRefresh = (): void => undefined;
		store.renewAccessToken.mockImplementationOnce(
			() =>
				new Promise<RenewResult>((resolve) => {
					releaseRefresh = () => {
						store.accessToken = renewedB;
						resolve(RENEWED);
					};
				})
		);

		store.accessToken = tokenA;
		const callA = accountMe();
		await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
		store.accessToken = tokenB; // a login as B lands while A's call is in flight
		store.sessionGeneration = 2;
		const callB = accountMe();
		await vi.waitFor(() => expect(store.renewAccessToken).toHaveBeenCalledTimes(1));
		releaseA(); // A's 401 arrives during B's refresh and is queued
		await new Promise((resolve) => setTimeout(resolve, 0));
		releaseRefresh();
		const [a, b] = await Promise.all([callA, callB]);

		expect(b.response?.status).toBe(200);
		expect(a.response?.status).toBe(401);
		const replayedWith = fetchMock.mock.calls
			.slice(2)
			.map(([req]) => (req as Request).headers.get('Authorization'));
		expect(replayedWith).toEqual([`Bearer ${renewedB}`]);
	});

	// #1500 case 1: the refused refresh belonged to a session that a new login replaced.
	it('answers a neutral 503, not 401, when an older session refresh is refused', async () => {
		store.accessToken = jwtFor('user-a');
		store.renewAccessToken.mockImplementationOnce(async () => {
			store.accessToken = jwtFor('user-a', { jti: 'new-login' }); // the user signed in again
			store.sessionGeneration = 2;
			throw new RefreshResponseError(401); // the old session's refresh is refused
		});

		const { response } = await accountMe();

		expect(response?.status).toBe(503);
		expect(fetchMock).toHaveBeenCalledTimes(1); // never replayed with the new session's token
	});

	it('never replays under a new session of the same user', async () => {
		store.accessToken = jwtFor('user-a');
		store.renewAccessToken.mockImplementationOnce(async () => {
			store.accessToken = jwtFor('user-a', { jti: 'new-login' });
			store.sessionGeneration = 2; // signed out and in again meanwhile
			return RENEWED;
		});

		const { response } = await accountMe();

		expect(response?.status).toBe(401);
		expect(fetchMock).toHaveBeenCalledTimes(1);
	});

	// #1500 case 2: a renewal landed while the call was in flight, then a later one failed.
	it('replays once with the current token of the same session while a retry is queued', async () => {
		const older = jwtFor('user-a', { jti: 'old' });
		const current = jwtFor('user-a', { jti: 'current' });
		store.accessToken = older;
		let releaseFirst = (): void => undefined;
		fetchMock
			.mockImplementationOnce(
				() =>
					new Promise<Response>((resolve) => {
						releaseFirst = () => resolve(new Response(null, { status: 401 }));
					})
			)
			.mockResolvedValueOnce(Response.json({ id: 'user-a' }));

		const call = accountMe();
		await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
		store.accessToken = current; // a renewal landed meanwhile...
		store.refreshRetryPending = true; // ...and a later one failed and queued a retry
		releaseFirst();
		const { response } = await call;

		expect(response?.status).toBe(200);
		expect(store.renewAccessToken).not.toHaveBeenCalled();
		expect((fetchMock.mock.calls[1][0] as Request).headers.get('Authorization')).toBe(
			`Bearer ${current}`
		);
	});

	it('does not use the current token when it belongs to another session', async () => {
		store.accessToken = jwtFor('user-a', { jti: 'old' });
		let releaseFirst = (): void => undefined;
		fetchMock.mockImplementationOnce(
			() =>
				new Promise<Response>((resolve) => {
					releaseFirst = () => resolve(new Response(null, { status: 401 }));
				})
		);

		const call = accountMe();
		await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
		store.accessToken = jwtFor('user-a', { jti: 'new-login' });
		store.sessionGeneration = 2; // a new login, not a renewal
		store.refreshRetryPending = true;
		releaseFirst();
		const { response } = await call;

		expect(response?.status).toBe(503);
		expect(fetchMock).toHaveBeenCalledTimes(1);
	});

	// CodeRabbit on #1511: sending a request consumes its body.
	it('replays a call with a body after the first send consumed it', async () => {
		store.accessToken = jwtFor('user-a');
		const renewed = jwtFor('user-a', { jti: 'new' });
		store.renewAccessToken.mockImplementationOnce(async () => {
			store.accessToken = renewed;
			return RENEWED;
		});
		const bodies: string[] = [];
		fetchMock.mockImplementation(async (input) => {
			const req = input as Request;
			bodies.push(await req.text()); // a real fetch reads the body
			return bodies.length === 1
				? new Response(null, { status: 401 })
				: Response.json({ id: 'user-a' });
		});

		const { response } = await accountUpdateProfile({ body: { first_name: 'Ada' } as never });

		expect(response?.status).toBe(200);
		expect(bodies[1]).toBe(bodies[0]);
		expect(bodies[1]).toContain('Ada');
		const [first, again] = fetchMock.mock.calls.map(([req]) => req as Request);
		expect(again.headers.get('Accept-Language')).toBe(first.headers.get('Accept-Language'));
		expect(again.headers.get('Accept-Language')).toBeTruthy();
	});

	it('asks a stalled cold session to renew on a 401, without replaying the call', async () => {
		store.accessToken = null;
		store.isAuthenticated = false;
		store.resumeStalledRefresh.mockClear();

		const { response } = await accountMe();

		expect(response?.status).toBe(401);
		expect(store.resumeStalledRefresh).toHaveBeenCalledTimes(1);
		expect(fetchMock).toHaveBeenCalledTimes(1);
		store.isAuthenticated = true;
	});

	// #1514: a 401 that resumes a stalled renewal NOW waits for it and is sent again
	// once, as on the normal 401 path. Only a throttled resume answers 503.
	it('replays the call once when its 401 resumed a stalled renewal at once', async () => {
		const renewed = jwtFor('user-a', { jti: 'renewed' });
		store.accessToken = jwtFor('user-a'); // expired in memory
		store.refreshStalled = true;
		store.resumeStalledRefresh.mockImplementationOnce(() => true);
		store.renewAccessToken.mockImplementationOnce(async () => {
			store.accessToken = renewed;
			store.refreshStalled = false;
			return RENEWED;
		});
		fetchMock
			.mockResolvedValueOnce(new Response(null, { status: 401 }))
			.mockResolvedValueOnce(new Response(JSON.stringify({ id: 'user-a' }), { status: 200 }));

		const { response } = await accountMe();

		expect(response?.status).toBe(200);
		expect(fetchMock).toHaveBeenCalledTimes(2);
		const again = fetchMock.mock.calls[1][0] as Request;
		expect(again.headers.get('Authorization')).toBe(`Bearer ${renewed}`);
	});

	it('does not replay a resumed call under another identity', async () => {
		store.accessToken = jwtFor('user-a');
		store.refreshStalled = true;
		store.resumeStalledRefresh.mockImplementationOnce(() => true);
		store.renewAccessToken.mockImplementationOnce(async () => {
			store.accessToken = jwtFor('user-b');
			store.sessionGeneration++; // the store started a new session
			return RENEWED;
		});

		const { response } = await accountMe();

		expect(response?.status).toBe(401);
		expect(fetchMock).toHaveBeenCalledTimes(1);
	});

	it('does not replay a resumed call that was sent in an earlier session', async () => {
		store.accessToken = jwtFor('user-a');
		store.refreshStalled = true;
		store.resumeStalledRefresh.mockImplementationOnce(() => true);
		store.renewAccessToken.mockImplementationOnce(async () => {
			store.accessToken = jwtFor('user-a', { jti: 'renewed' }); // same user...
			store.sessionGeneration++; // ...but a sign-out and new sign-in landed meanwhile
			return RENEWED;
		});

		const { response } = await accountMe();

		expect(response?.status).toBe(401);
		expect(fetchMock).toHaveBeenCalledTimes(1);
	});

	it('answers 503 when the resume is throttled, without renewing', async () => {
		store.accessToken = jwtFor('user-a');
		store.refreshStalled = true;
		store.resumeStalledRefresh.mockImplementationOnce(() => false);

		const { response } = await accountMe();

		expect(response?.status).toBe(503);
		expect(store.renewAccessToken).not.toHaveBeenCalled();
		expect(fetchMock).toHaveBeenCalledTimes(1);
	});

	it('answers 503 while a renewal retry is queued, even when asked to resume', async () => {
		store.accessToken = jwtFor('user-a');
		store.refreshRetryPending = true;

		const { response } = await accountMe();

		expect(response?.status).toBe(503);
		expect(store.renewAccessToken).not.toHaveBeenCalled();
	});

	it('does not start a refresh per 401 while the retries are stalled', async () => {
		store.accessToken = jwtFor('user-a'); // expired in memory
		store.refreshStalled = true;
		store.resumeStalledRefresh.mockClear();

		const { response } = await accountMe();

		expect(response?.status).toBe(503);
		expect(store.renewAccessToken).not.toHaveBeenCalled();
		expect(store.resumeStalledRefresh).toHaveBeenCalledTimes(1);
	});
});
