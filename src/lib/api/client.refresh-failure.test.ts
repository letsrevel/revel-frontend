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

	it('retries with the new session token when a login took over meanwhile', async () => {
		store.refreshAccessToken.mockImplementationOnce(async () => {
			store.accessToken = 'new-session-token'; // login() landed during the failed refresh
			throw new RefreshNetworkError(new TypeError('Failed to fetch'));
		});
		fetchMock
			.mockResolvedValueOnce(new Response(null, { status: 401 }))
			.mockResolvedValueOnce(Response.json({ id: 'u1' }));

		const { response } = await accountMe();

		expect(response?.status).toBe(200);
		const retried = fetchMock.mock.calls[1][0] as Request;
		expect(retried.headers.get('Authorization')).toBe('Bearer new-session-token');
	});
});
