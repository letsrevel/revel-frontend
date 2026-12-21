import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('$lib/api/client', () => ({
	authObtainToken: vi.fn(),
	authObtainTokenWithOtp: vi.fn(),
	accountMe: vi.fn(),
	permissionMyPermissions: vi.fn()
}));

vi.mock('$lib/utils/seat-holds', () => ({
	hasAnonymousHolds: vi.fn(() => false),
	releaseAnonymousHolds: vi.fn(async () => undefined)
}));

import { accountMe, authObtainToken, permissionMyPermissions } from '$lib/api/client';
import { hasAnonymousHolds, releaseAnonymousHolds } from '$lib/utils/seat-holds';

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

type Store = (typeof import('./auth.svelte'))['authStore'];
let current: Store | null = null;

/** A fresh store; afterEach logs it out even when the test fails, so its retry
 * timer and wake listeners cannot act in a later test. */
async function loadStore(): Promise<Store> {
	current = (await import('./auth.svelte')).authStore;
	return current;
}

beforeEach(() => {
	vi.resetModules();
	fetchMock.mockReset();
	vi.stubGlobal('fetch', fetchMock);
	vi.mocked(accountMe).mockResolvedValue({ data: { id: 'u1' } } as never);
	vi.mocked(permissionMyPermissions).mockResolvedValue({ data: {} } as never);
	vi.mocked(hasAnonymousHolds).mockReturnValue(false);
	vi.mocked(releaseAnonymousHolds).mockClear();
});

afterEach(async () => {
	await current?.logout();
	current = null;
	vi.unstubAllGlobals();
	vi.useRealTimers();
});

// #1496: a refresh that fails for a reason that says nothing about the session
// (no network after a device wakes up, a 502/5xx, a 429) must not end it.
describe('authStore refresh: transient failures keep the session (#1496)', () => {
	it('keeps the session when the refresh request has no network', async () => {
		const authStore = await loadStore();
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
			const authStore = await loadStore();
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
		const authStore = await loadStore();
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

	it('still ends the session on a 401 without a rejected token (no refresh cookie)', async () => {
		vi.useFakeTimers();
		const authStore = await loadStore();
		authStore.setAccessToken(fakeJwt());
		fetchMock.mockImplementation(async () =>
			jsonResponse(401, { message: 'No refresh token available' })
		);

		const refresh = authStore.refreshAccessToken();
		const outcome = expect(refresh).rejects.toThrow('401');
		await vi.advanceTimersByTimeAsync(500);
		await outcome;

		expect(authStore.isAuthenticated).toBe(false);
		expect(fetchMock.mock.calls.map(([, init]) => init?.method)).toEqual(['POST', 'POST']);
	});

	// #1515: only a confirmed 401 from the refresh endpoint ends a session. A 2xx
	// without a usable token or another 4xx (a proxy, a captive portal) is transient.
	it('keeps the session when a 200 carries no access token', async () => {
		const authStore = await loadStore();
		const token = fakeJwt();
		authStore.setAccessToken(token);
		fetchMock.mockResolvedValueOnce(jsonResponse(200, {}));

		await expect(authStore.refreshAccessToken()).rejects.toThrow();

		expect(authStore.isAuthenticated).toBe(true);
		expect(authStore.accessToken).toBe(token);
	});

	it('keeps the session when the connection drops while the 200 body streams', async () => {
		const authStore = await loadStore();
		const token = fakeJwt();
		authStore.setAccessToken(token);
		const broken = new Response('{"access":', { status: 200 });
		vi.spyOn(broken, 'json').mockRejectedValue(new TypeError('network error'));
		fetchMock.mockResolvedValueOnce(broken);

		await expect(authStore.refreshAccessToken()).rejects.toThrow();

		expect(authStore.accessToken).toBe(token);
	});

	it('keeps the session on a 200 whose body is not JSON (a captive portal page)', async () => {
		const authStore = await loadStore();
		const token = fakeJwt();
		authStore.setAccessToken(token);
		fetchMock.mockResolvedValueOnce(new Response('<html>', { status: 200 }));

		await expect(authStore.refreshAccessToken()).rejects.toThrow();

		expect(authStore.isAuthenticated).toBe(true);
		expect(authStore.accessToken).toBe(token);
	});

	it.each([400, 403, 404, 407])(
		'keeps the session on a %i from the refresh endpoint',
		async (status) => {
			const authStore = await loadStore();
			const token = fakeJwt();
			authStore.setAccessToken(token);
			fetchMock.mockResolvedValueOnce(new Response('blocked', { status }));

			await expect(authStore.refreshAccessToken()).rejects.toThrow();

			expect(authStore.isAuthenticated).toBe(true);
			expect(authStore.accessToken).toBe(token);
		}
	);

	it('stops retrying after repeated tokenless 200s, and keeps the session', async () => {
		vi.useFakeTimers();
		const authStore = await loadStore();
		const token = fakeJwt();
		authStore.setAccessToken(token);
		fetchMock.mockImplementation(async () => jsonResponse(200, {}));

		await expect(authStore.refreshAccessToken()).rejects.toThrow();
		await vi.advanceTimersByTimeAsync(600_000);

		expect(authStore.refreshStalled).toBe(true);
		expect(authStore.accessToken).toBe(token);
		fetchMock.mockClear();
		await vi.advanceTimersByTimeAsync(600_000);
		expect(fetchMock).not.toHaveBeenCalled(); // stalled: no storm
	});

	// #1515: a refresh that never answers must settle (as a network failure), not
	// hold every later 401 behind it.
	it('keeps the session when the refresh request never answers', async () => {
		vi.useFakeTimers();
		const authStore = await loadStore();
		const token = fakeJwt();
		authStore.setAccessToken(token);
		fetchMock.mockImplementationOnce(
			(_input, init) =>
				new Promise<Response>((_resolve, reject) => {
					init?.signal?.addEventListener('abort', () => reject(init.signal?.reason));
				})
		);

		const refresh = authStore.refreshAccessToken();
		const outcome = expect(refresh).rejects.toThrow('no response');
		await vi.advanceTimersByTimeAsync(20_000);
		await outcome;

		expect(authStore.isAuthenticated).toBe(true);
		expect(authStore.accessToken).toBe(token);
		expect(authStore.refreshRetryPending).toBe(true);
	});

	it('retries a transient failure on its own and picks up the new token', async () => {
		vi.useFakeTimers();
		const authStore = await loadStore();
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
		const authStore = await loadStore();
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

	it('releases anonymous seat holds when a retry completes a cold bootstrap', async () => {
		vi.useFakeTimers();
		const authStore = await loadStore();
		vi.mocked(hasAnonymousHolds).mockReturnValue(true);
		fetchMock
			.mockRejectedValueOnce(new TypeError('Failed to fetch'))
			.mockResolvedValueOnce(jsonResponse(200, { access: fakeJwt() }));

		await expect(authStore.refreshAccessToken()).rejects.toThrow();
		expect(releaseAnonymousHolds).not.toHaveBeenCalled();
		await vi.advanceTimersByTimeAsync(60_000);

		expect(releaseAnonymousHolds).toHaveBeenCalledTimes(1);
		authStore.logout();
	});

	it('a stale refresh failing after a session swap neither retries nor opens the gate', async () => {
		vi.useFakeTimers();
		const authStore = await loadStore();
		let rejectFetch: (reason: unknown) => void = () => undefined;
		fetchMock.mockImplementationOnce(
			() => new Promise<Response>((_resolve, reject) => (rejectFetch = reject))
		);

		const refresh = authStore.refreshAccessToken();
		authStore.resetForSwap(); // the new identity's bootstrap gate is armed
		let gateOpen = false;
		void authStore.waitForAuthReady().then(() => (gateOpen = true));
		rejectFetch(new TypeError('Failed to fetch'));
		await expect(refresh).rejects.toThrow();
		await vi.advanceTimersByTimeAsync(10_000); // below waitForAuthReady's 15 s cap

		expect(gateOpen).toBe(false);
		expect(fetchMock).toHaveBeenCalledTimes(1);
		authStore.logout();
	});

	it('keeps the bootstrap pending while a cold retry is queued', async () => {
		vi.useFakeTimers();
		const authStore = await loadStore();
		const fresh = fakeJwt();
		fetchMock
			.mockRejectedValueOnce(new TypeError('Failed to fetch'))
			.mockResolvedValueOnce(jsonResponse(200, { access: fresh }));

		authStore.setBootstrapState('pending');
		await expect(authStore.refreshAccessToken()).rejects.toThrow();
		authStore.setBootstrapState('settled'); // what the layout's .finally does
		expect(authStore.bootstrapState).toBe('pending');

		await vi.advanceTimersByTimeAsync(60_000);
		expect(authStore.accessToken).toBe(fresh);
		expect(authStore.bootstrapState).toBe('settled');
	});

	it('stops showing a loading state when the first retry fails too', async () => {
		vi.useFakeTimers();
		const authStore = await loadStore();
		fetchMock.mockRejectedValue(new TypeError('Failed to fetch')); // offline or blocked

		authStore.setBootstrapState('pending');
		await expect(authStore.refreshAccessToken()).rejects.toThrow();
		authStore.setBootstrapState('settled');
		expect(authStore.bootstrapState).toBe('pending');

		await vi.advanceTimersByTimeAsync(3_000); // the first retry (2 s) fails as well
		expect(authStore.bootstrapState).toBe('settled');
		expect(authStore.isAuthenticated).toBe(false);
	});

	it('a refresh failing during the logout wait leaves no retry behind', async () => {
		vi.useFakeTimers();
		const authStore = await loadStore();
		authStore.setAccessToken(fakeJwt());
		let rejectFetch: (reason: unknown) => void = () => undefined;
		fetchMock.mockImplementationOnce(
			() => new Promise<Response>((_resolve, reject) => (rejectFetch = reject))
		);

		const refresh = authStore.refreshAccessToken().catch(() => undefined);
		const settled = authStore.waitForAuthSettled(); // standalone /logout: no logout() call
		rejectFetch(new TypeError('Failed to fetch'));
		await refresh;
		await settled;
		fetchMock.mockClear();
		window.dispatchEvent(new Event('online'));
		await vi.advanceTimersByTimeAsync(120_000);

		expect(fetchMock).not.toHaveBeenCalled();
	});

	it('a logout during a cold bootstrap does not wait for the 15 s cap', async () => {
		vi.useFakeTimers();
		const authStore = await loadStore();
		authStore.markBootstrapPending(); // the layout arms the gate on a cold load
		let resolveFetch: (value: Response) => void = () => undefined;
		fetchMock.mockImplementationOnce(() => new Promise<Response>((r) => (resolveFetch = r)));

		const refresh = authStore.refreshAccessToken();
		let done = false;
		void authStore.waitForAuthSettled().then(() => (done = true));
		resolveFetch(jsonResponse(200, { access: fakeJwt() }));
		await refresh;
		await vi.advanceTimersByTimeAsync(100);

		expect(done).toBe(true);
	});

	it('a new login drops the queued retry of the previous session', async () => {
		vi.useFakeTimers();
		const authStore = await loadStore();
		fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
		await expect(authStore.refreshAccessToken()).rejects.toThrow();
		vi.mocked(authObtainToken).mockResolvedValueOnce({
			data: { access: fakeJwt(), refresh: 'r' },
			error: undefined
		} as never);

		await authStore.login('user@example.com', 'secret');
		fetchMock.mockClear();
		await vi.advanceTimersByTimeAsync(120_000);

		expect(fetchMock).not.toHaveBeenCalled();
	});

	it('starts no queued retry once a logout is under way', async () => {
		vi.useFakeTimers();
		const authStore = await loadStore();
		authStore.setAccessToken(fakeJwt());
		fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
		await expect(authStore.refreshAccessToken()).rejects.toThrow();
		fetchMock.mockClear();

		await authStore.waitForAuthSettled(); // postLogout's guard, before the /logout POST
		await vi.advanceTimersByTimeAsync(120_000);

		expect(fetchMock).not.toHaveBeenCalled();
	});

	it('does not retry after the user logs out', async () => {
		vi.useFakeTimers();
		const authStore = await loadStore();
		authStore.setAccessToken(fakeJwt());
		fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));

		await expect(authStore.refreshAccessToken()).rejects.toThrow();
		await authStore.logout();
		fetchMock.mockClear();
		await vi.advanceTimersByTimeAsync(120_000);

		expect(fetchMock).not.toHaveBeenCalled();
		expect(authStore.isAuthenticated).toBe(false);
	});

	it('runs a pending retry early when the browser comes back online', async () => {
		vi.useFakeTimers();
		const authStore = await loadStore();
		const fresh = fakeJwt();
		fetchMock
			.mockRejectedValueOnce(new TypeError('Failed to fetch'))
			.mockRejectedValueOnce(new TypeError('Failed to fetch')) // first rung (2 s) fails too
			.mockResolvedValueOnce(jsonResponse(200, { access: fresh }));

		await expect(authStore.refreshAccessToken()).rejects.toThrow();
		await vi.advanceTimersByTimeAsync(2_100); // next rung is now 5 s away
		await vi.advanceTimersByTimeAsync(2_100); // past the 2 s wake gap
		window.dispatchEvent(new Event('online'));
		await vi.advanceTimersByTimeAsync(10);

		expect(authStore.accessToken).toBe(fresh);
	});

	it('runs a pending retry at once when the browser comes back online right after a failure', async () => {
		vi.useFakeTimers();
		const authStore = await loadStore();
		const fresh = fakeJwt();
		fetchMock
			.mockRejectedValueOnce(new TypeError('Failed to fetch'))
			.mockResolvedValueOnce(jsonResponse(200, { access: fresh }));

		await expect(authStore.refreshAccessToken()).rejects.toThrow();
		await vi.advanceTimersByTimeAsync(500); // well inside the 2 s wake gap
		window.dispatchEvent(new Event('online'));
		await vi.advanceTimersByTimeAsync(10); // far below the first rung (2 s)

		expect(authStore.accessToken).toBe(fresh);
	});

	it('ignores wake events within 2 s of the last attempt (no backoff bypass)', async () => {
		vi.useFakeTimers();
		const authStore = await loadStore();
		fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));

		await expect(authStore.refreshAccessToken()).rejects.toThrow();
		fetchMock.mockClear();
		for (let i = 0; i < 5; i++) {
			Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
			document.dispatchEvent(new Event('visibilitychange')); // tab switching
			await vi.advanceTimersByTimeAsync(100);
		}

		expect(fetchMock).not.toHaveBeenCalled();
	});

	it('refreshes at once when the page becomes visible after the device slept', async () => {
		vi.useFakeTimers();
		const authStore = await loadStore();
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
