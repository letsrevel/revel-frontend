import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('$lib/api/client', () => ({
	authObtainToken: vi.fn(),
	authObtainTokenWithOtp: vi.fn(),
	accountMe: vi.fn(),
	permissionMyPermissions: vi.fn()
}));

import { accountMe, permissionMyPermissions } from '$lib/api/client';

/** A JWT-shaped token whose payload expires `ttlSeconds` from now (default 1 h). */
function fakeJwt(ttlSeconds = 3600, userId = 'u1'): string {
	const payload = btoa(
		JSON.stringify({ user_id: userId, exp: Math.floor(Date.now() / 1000) + ttlSeconds })
	);
	return `header.${payload}.sig`;
}

function jsonResponse(status: number, body: unknown): Response {
	return new Response(JSON.stringify(body), {
		status,
		headers: { 'Content-Type': 'application/json' }
	});
}

const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
	vi.resetModules();
	fetchMock.mockReset();
	vi.stubGlobal('fetch', fetchMock);
	vi.mocked(accountMe).mockResolvedValue({ data: { id: 'u1' } } as never);
	vi.mocked(permissionMyPermissions).mockResolvedValue({ data: {} } as never);
});

afterEach(() => {
	vi.unstubAllGlobals();
	vi.useRealTimers();
});

// #1496: a refresh that fails for a reason that says nothing about the session
// (no network after a device wakes up, a 502/5xx, a 429) must not end it.
describe('authStore refresh: transient failures keep the session (#1496)', () => {
	it('keeps the session when the refresh request has no network', async () => {
		const { authStore } = await import('./auth.svelte');
		const token = fakeJwt();
		authStore.setAccessToken(token);
		fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));

		await expect(authStore.refreshAccessToken()).rejects.toThrow();

		expect(authStore.isAuthenticated).toBe(true);
		expect(authStore.accessToken).toBe(token);
		authStore.logout();
	});

	it.each([502, 503, 500, 429])(
		'keeps the session on a %i from the refresh endpoint',
		async (status) => {
			const { authStore } = await import('./auth.svelte');
			authStore.setAccessToken(fakeJwt());
			fetchMock.mockResolvedValueOnce(
				jsonResponse(status, { message: 'Token refresh unavailable' })
			);

			await expect(authStore.refreshAccessToken()).rejects.toThrow();

			expect(authStore.isAuthenticated).toBe(true);
			authStore.logout();
		}
	);

	it('still ends the session when the refresh is rejected (401 after the heal retry)', async () => {
		vi.useFakeTimers();
		const { authStore } = await import('./auth.svelte');
		authStore.setAccessToken(fakeJwt());
		fetchMock
			.mockResolvedValueOnce(jsonResponse(401, { message: 'x', rejected: 'fp' }))
			.mockResolvedValueOnce(jsonResponse(401, { message: 'x', rejected: 'fp' }))
			.mockResolvedValueOnce(jsonResponse(200, { cleared: true }));

		const refresh = authStore.refreshAccessToken();
		const outcome = expect(refresh).rejects.toThrow('401');
		await vi.advanceTimersByTimeAsync(500);
		await outcome;

		expect(authStore.isAuthenticated).toBe(false);
	});

	it('ends the session, without retrying, when a 200 carries no access token', async () => {
		vi.useFakeTimers();
		const { authStore } = await import('./auth.svelte');
		authStore.setAccessToken(fakeJwt());
		fetchMock.mockResolvedValueOnce(jsonResponse(200, {}));

		await expect(authStore.refreshAccessToken()).rejects.toThrow('No access token');
		expect(authStore.isAuthenticated).toBe(false);
		fetchMock.mockClear();
		await vi.advanceTimersByTimeAsync(120_000);
		expect(fetchMock).not.toHaveBeenCalled();
	});

	it('retries a transient failure on its own and picks up the new token', async () => {
		vi.useFakeTimers();
		const { authStore } = await import('./auth.svelte');
		authStore.setAccessToken(fakeJwt());
		const fresh = fakeJwt(3600, 'u1');
		fetchMock
			.mockRejectedValueOnce(new TypeError('Failed to fetch'))
			.mockResolvedValueOnce(jsonResponse(200, { access: fresh }));

		await expect(authStore.refreshAccessToken()).rejects.toThrow();
		await vi.advanceTimersByTimeAsync(60_000);

		expect(authStore.accessToken).toBe(fresh);
		expect(authStore.isAuthenticated).toBe(true);
		authStore.logout();
	});

	it('finishes a cold bootstrap (empty store) once the network is back', async () => {
		vi.useFakeTimers();
		const { authStore } = await import('./auth.svelte');
		const fresh = fakeJwt();
		fetchMock
			.mockRejectedValueOnce(new TypeError('Failed to fetch'))
			.mockResolvedValueOnce(jsonResponse(200, { access: fresh }));

		await expect(authStore.refreshAccessToken()).rejects.toThrow();
		expect(authStore.isAuthenticated).toBe(false);
		await vi.advanceTimersByTimeAsync(60_000);

		expect(authStore.accessToken).toBe(fresh);
		authStore.logout();
	});

	it('does not retry after the user logs out', async () => {
		vi.useFakeTimers();
		const { authStore } = await import('./auth.svelte');
		authStore.setAccessToken(fakeJwt());
		fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));

		await expect(authStore.refreshAccessToken()).rejects.toThrow();
		await authStore.logout();
		fetchMock.mockClear();
		await vi.advanceTimersByTimeAsync(120_000);

		expect(fetchMock).not.toHaveBeenCalled();
		expect(authStore.isAuthenticated).toBe(false);
	});

	it('runs a pending retry at once when the browser comes back online', async () => {
		vi.useFakeTimers();
		const { authStore } = await import('./auth.svelte');
		const fresh = fakeJwt();
		fetchMock
			.mockRejectedValueOnce(new TypeError('Failed to fetch'))
			.mockResolvedValueOnce(jsonResponse(200, { access: fresh }));

		await expect(authStore.refreshAccessToken()).rejects.toThrow();
		window.dispatchEvent(new Event('online'));
		// Far below the first backoff rung (2 s): only the online event can explain a refresh.
		await vi.advanceTimersByTimeAsync(10);

		expect(authStore.accessToken).toBe(fresh);
		authStore.logout();
	});

	it('refreshes at once when the page becomes visible after the device slept', async () => {
		vi.useFakeTimers();
		const { authStore } = await import('./auth.svelte');
		authStore.setAccessToken(fakeJwt(3600));
		const fresh = fakeJwt(7200);
		fetchMock.mockResolvedValue(jsonResponse(200, { access: fresh }));

		// The device slept for 2 h: the clock moved on, the refresh timer did not run.
		vi.setSystemTime(Date.now() + 2 * 60 * 60 * 1000);
		Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
		document.dispatchEvent(new Event('visibilitychange'));
		await vi.advanceTimersByTimeAsync(0);

		expect(fetchMock).toHaveBeenCalled();
		expect(authStore.accessToken).toBe(fresh);
		authStore.logout();
	});
});
