import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { RefreshNetworkError, RefreshResponseError } from '$lib/stores/auth-refresh-retry';

// The real interceptors of client.ts, with the store reduced to what they read.
const store = vi.hoisted(() => ({
	accessToken: 'expired-token' as string | null,
	isAuthenticated: true,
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
});
