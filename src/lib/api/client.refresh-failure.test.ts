import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { RefreshNetworkError, RefreshResponseError } from '$lib/stores/auth-refresh-retry';

// The real interceptors of client.ts, with the store reduced to what they read.
const store = vi.hoisted(() => ({
	accessToken: 'expired-token' as string | null,
	isAuthenticated: true,
	refreshRetryPending: false,
	waitForAuthReady: vi.fn(async () => undefined),
	refreshAccessToken: vi.fn<() => Promise<void>>()
}));
vi.mock('$lib/stores/auth.svelte', () => ({ authStore: store }));

import { accountMe } from './client';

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
	store.refreshAccessToken.mockReset();
});

afterEach(() => vi.unstubAllGlobals());

// #1496: a 401 whose token refresh then fails transiently must not look like a lost
// session to the caller (hydration would log out on a 401).
describe('API client 401 interceptor after a failed refresh', () => {
	it('answers 503 when the refresh failed transiently', async () => {
		store.refreshAccessToken.mockRejectedValueOnce(
			new RefreshNetworkError(new TypeError('Failed to fetch'))
		);

		const { response } = await accountMe();

		expect(response?.status).toBe(503);
	});

	it('keeps the 401 when the refresh was rejected', async () => {
		store.refreshAccessToken.mockRejectedValueOnce(new RefreshResponseError(401));

		const { response } = await accountMe();

		expect(response?.status).toBe(401);
	});

	it('does not start another refresh while a retry is queued', async () => {
		store.refreshRetryPending = true;

		const { response } = await accountMe();

		expect(response?.status).toBe(503);
		expect(store.refreshAccessToken).not.toHaveBeenCalled();
	});

	it('never replays a call under a token that took over meanwhile', async () => {
		store.refreshAccessToken.mockImplementationOnce(async () => {
			store.accessToken = 'other-identity-token'; // login or swap landed meanwhile
			throw new RefreshNetworkError(new TypeError('Failed to fetch'));
		});

		const { response } = await accountMe();

		expect(response?.status).toBe(503);
		expect(fetchMock).toHaveBeenCalledTimes(1);
	});

	it('does not replay a call when the refresh lands on another identity (session swap)', async () => {
		store.accessToken = jwtFor('user-a');
		store.refreshAccessToken.mockImplementationOnce(async () => {
			store.accessToken = jwtFor('user-b'); // impersonation started meanwhile
		});

		const { response } = await accountMe();

		expect(response?.status).toBe(401);
		expect(fetchMock).toHaveBeenCalledTimes(1);
	});

	it('does not replay a call when impersonation started for the same user id', async () => {
		store.accessToken = jwtFor('user-a');
		store.refreshAccessToken.mockImplementationOnce(async () => {
			store.accessToken = jwtFor('user-a', { is_impersonated: true, impersonated_by_id: 'admin' });
		});

		const { response } = await accountMe();

		expect(response?.status).toBe(401);
		expect(fetchMock).toHaveBeenCalledTimes(1);
	});

	it('replays the call with the new token of the same identity', async () => {
		store.accessToken = jwtFor('user-a');
		const renewed = jwtFor('user-a', { jti: 'new' });
		store.refreshAccessToken.mockImplementationOnce(async () => {
			store.accessToken = renewed;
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
		store.refreshAccessToken.mockImplementationOnce(async () => {
			store.accessToken = jwtFor('user-b');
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
		store.refreshAccessToken.mockImplementationOnce(
			() =>
				new Promise<void>((resolve) => {
					releaseRefresh = () => {
						store.accessToken = renewedB;
						resolve();
					};
				})
		);

		store.accessToken = tokenA;
		const callA = accountMe();
		await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
		store.accessToken = tokenB; // a login as B lands while A's call is in flight
		const callB = accountMe();
		await vi.waitFor(() => expect(store.refreshAccessToken).toHaveBeenCalledTimes(1));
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
});
