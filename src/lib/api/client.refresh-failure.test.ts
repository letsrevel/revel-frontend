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
});
