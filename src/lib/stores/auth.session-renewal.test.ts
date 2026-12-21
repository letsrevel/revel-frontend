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

import { accountMe, permissionMyPermissions } from '$lib/api/client';

function fakeJwt(ttlSeconds = 3600, jti = 'a', userId = 'u1'): string {
	const payload = btoa(
		JSON.stringify({ user_id: userId, jti, exp: Math.floor(Date.now() / 1000) + ttlSeconds })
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

/** How many times POST /api/auth/refresh went out. */
function refreshPosts(): number {
	return fetchMock.mock.calls.filter(
		([url, init]) => url === '/api/auth/refresh' && init?.method === 'POST'
	).length;
}

type Store = (typeof import('./auth.svelte'))['authStore'];
let current: Store | null = null;

async function loadStore(): Promise<Store> {
	current = (await import('./auth.svelte')).authStore;
	return current;
}

beforeEach(() => {
	vi.resetModules();
	fetchMock.mockReset();
	vi.stubGlobal('fetch', fetchMock);
	vi.mocked(accountMe).mockReset();
	vi.mocked(accountMe).mockResolvedValue({ data: { id: 'u1' } } as never);
	vi.mocked(permissionMyPermissions).mockResolvedValue({ data: {} } as never);
});

afterEach(async () => {
	await current?.logout();
	current = null;
	vi.unstubAllGlobals();
	vi.useRealTimers();
});

// #1500 case 5: a 5xx that is not a capacity error (502/503/504) repeats on every
// try. It must not be retried every 60 s forever, and it must not end the session:
// only a refused refresh (401) does.
describe('a repeating server error (#1500)', () => {
	it('stops automatic retries after 3 failures, keeps the session, and renews on the next wake', async () => {
		vi.useFakeTimers();
		const authStore = await loadStore();
		const token = fakeJwt();
		authStore.setAccessToken(token);
		fetchMock.mockImplementation(async () => jsonResponse(500, { message: 'x' }));

		await expect(authStore.refreshAccessToken()).rejects.toThrow('500');
		await vi.advanceTimersByTimeAsync(10 * 60_000);

		expect(refreshPosts()).toBe(3);
		expect(authStore.accessToken).toBe(token);
		expect(authStore.sessionAlive).toBe(true);
		expect(authStore.refreshRetryPending).toBe(false);

		window.dispatchEvent(new Event('online'));
		await vi.advanceTimersByTimeAsync(0);
		expect(refreshPosts()).toBe(4);
		await vi.advanceTimersByTimeAsync(10 * 60_000);
		expect(refreshPosts()).toBe(4); // still no automatic retries

		const renewed = fakeJwt(3600, 'renewed');
		fetchMock.mockImplementation(async () => jsonResponse(200, { access: renewed }));
		authStore.resumeStalledRefresh(); // user navigation
		await vi.advanceTimersByTimeAsync(0);
		expect(authStore.accessToken).toBe(renewed);
	});

	// #1514: a 401 that arrives while a navigation or a wake already resumed the
	// stalled renewal may wait for that renewal too, not only one it started.
	it('reports a renewal already in flight to a later resume', async () => {
		vi.useFakeTimers();
		const authStore = await loadStore();
		authStore.setAccessToken(fakeJwt());
		fetchMock.mockImplementation(async () => jsonResponse(500, { message: 'x' }));
		await expect(authStore.refreshAccessToken()).rejects.toThrow('500');
		await vi.advanceTimersByTimeAsync(10 * 60_000);
		expect(authStore.refreshStalled).toBe(true);

		let respond: (r: Response) => void = () => undefined;
		fetchMock.mockImplementation(() => new Promise<Response>((resolve) => (respond = resolve)));
		expect(authStore.resumeStalledRefresh()).toBe(true); // navigation: runs now
		expect(authStore.resumeStalledRefresh()).toBe(true); // a 401 meanwhile: joins it

		const renewed = fakeJwt(3600, 'u1');
		respond(jsonResponse(200, { access: renewed }));
		await vi.advanceTimersByTimeAsync(0);
		expect(authStore.accessToken).toBe(renewed);
		expect(refreshPosts()).toBe(4); // three failures, then the one shared renewal
	});

	it('keeps retrying a capacity error (502) without a limit', async () => {
		vi.useFakeTimers();
		const authStore = await loadStore();
		authStore.setAccessToken(fakeJwt());
		fetchMock.mockImplementation(async () => jsonResponse(502, { message: 'x' }));

		await expect(authStore.refreshAccessToken()).rejects.toThrow('502');
		await vi.advanceTimersByTimeAsync(10 * 60_000);

		expect(refreshPosts()).toBeGreaterThan(5);
		expect(authStore.refreshRetryPending).toBe(true);
	});
});

// #1500 case 3: once sign-out has begun, nothing starts a new renewal.
describe('renewals during sign-out (#1500)', () => {
	it('starts no new renewal from a wake event or a caller while sign-out waits', async () => {
		vi.useFakeTimers();
		const authStore = await loadStore();
		authStore.setAccessToken(fakeJwt());
		vi.setSystemTime(Date.now() + 57 * 60_000); // the token is now due for renewal
		authStore.markBootstrapPending(); // keeps the sign-out wait open
		const settled = authStore.waitForAuthSettled();

		window.dispatchEvent(new Event('online'));
		await expect(authStore.refreshAccessToken()).rejects.toThrow('sign-out');
		await vi.advanceTimersByTimeAsync(0);

		expect(refreshPosts()).toBe(0);
		await vi.advanceTimersByTimeAsync(15_000);
		await settled;
	});

	it('does not hold requests on a gate armed after sign-out began', async () => {
		vi.useFakeTimers();
		const authStore = await loadStore();
		const settled = authStore.waitForAuthSettled();
		await vi.advanceTimersByTimeAsync(0);
		authStore.markBootstrapPending(); // a session swap lands during sign-out
		await expect(authStore.refreshAccessToken()).rejects.toThrow('sign-out');

		let ready = false;
		void authStore.waitForAuthReady().then(() => (ready = true));
		await vi.advanceTimersByTimeAsync(0);
		expect(ready).toBe(true);
		await settled;
	});

	it('lets a renewal that was already running finish', async () => {
		const authStore = await loadStore();
		authStore.setAccessToken(fakeJwt());
		const renewed = fakeJwt(3600, 'renewed');
		let answer = (): void => undefined;
		fetchMock.mockImplementationOnce(
			() =>
				new Promise<Response>((resolve) => {
					answer = () => resolve(jsonResponse(200, { access: renewed }));
				})
		);
		const running = authStore.refreshAccessToken();
		await vi.waitFor(() => expect(refreshPosts()).toBe(1));

		const settled = authStore.waitForAuthSettled();
		answer();
		await running;
		await settled;

		expect(authStore.accessToken).toBe(renewed);
		expect(refreshPosts()).toBe(1);
	});
});

// #1500 case 4: queries that failed while a cold load had no token refetch once a
// retry restores the session. The layout watches this counter.
describe('session recovery signal (#1500)', () => {
	it('counts a session that a retry restored after a cold load without a token', async () => {
		vi.useFakeTimers();
		const authStore = await loadStore();
		fetchMock
			.mockResolvedValueOnce(jsonResponse(502, { message: 'x' }))
			.mockResolvedValueOnce(jsonResponse(200, { access: fakeJwt() }));

		await expect(authStore.refreshAccessToken()).rejects.toThrow('502');
		expect(authStore.sessionRecoveries).toBe(0);
		await vi.advanceTimersByTimeAsync(2_100);

		expect(authStore.isAuthenticated).toBe(true);
		expect(authStore.sessionRecoveries).toBe(1);
	});

	it('counts it too when the layout bootstrap, not the retry, restores the session', async () => {
		const authStore = await loadStore();
		fetchMock
			.mockResolvedValueOnce(jsonResponse(502, { message: 'x' }))
			.mockResolvedValueOnce(jsonResponse(200, { access: fakeJwt() }));

		await expect(authStore.refreshAccessToken()).rejects.toThrow('502');
		await authStore.refreshAccessToken(); // the root layout's re-bootstrap after a navigation

		expect(authStore.sessionRecoveries).toBe(1);
	});

	it('counts it too when the layout adopts an access cookie restored by the server', async () => {
		const authStore = await loadStore();
		fetchMock
			.mockResolvedValueOnce(jsonResponse(502, { message: 'x' }))
			.mockResolvedValueOnce(jsonResponse(200, { access: fakeJwt() }));

		await expect(authStore.refreshAccessToken()).rejects.toThrow('502');
		await authStore.loadSessionToken(); // a later SSR restored the access cookie: adopt it

		expect(authStore.sessionRecoveries).toBe(1);
	});

	it('ends the retry ladder when an adopt restores the session', async () => {
		vi.useFakeTimers();
		const authStore = await loadStore();
		fetchMock
			.mockResolvedValueOnce(jsonResponse(502, { message: 'x' }))
			.mockResolvedValueOnce(jsonResponse(200, { access: fakeJwt() }));

		await expect(authStore.refreshAccessToken()).rejects.toThrow('502');
		expect(authStore.refreshRetryPending).toBe(true);
		await authStore.loadSessionToken();
		expect(authStore.refreshRetryPending).toBe(false);

		await vi.advanceTimersByTimeAsync(10_000);
		expect(fetchMock).toHaveBeenCalledTimes(2); // no retry POST after the adopt
	});

	it('does not count an ordinary renewal of a live session', async () => {
		const authStore = await loadStore();
		authStore.setAccessToken(fakeJwt());
		fetchMock.mockResolvedValueOnce(jsonResponse(200, { access: fakeJwt(3600, 'b') }));

		await authStore.refreshAccessToken();

		expect(authStore.sessionRecoveries).toBe(0);
	});
});

// #1089: (auth) pages send the user to login once the session is confirmed gone.
describe('sessionRefused (#1089)', () => {
	it('is set when the refresh is refused after the heal retry', async () => {
		vi.useFakeTimers();
		const authStore = await loadStore();
		authStore.setAccessToken(fakeJwt());
		fetchMock
			.mockResolvedValueOnce(jsonResponse(401, { message: 'x', rejected: 'fp' }))
			.mockResolvedValueOnce(jsonResponse(401, { message: 'x', rejected: 'fp' }))
			.mockResolvedValueOnce(jsonResponse(200, { cleared: true }));

		const refresh = expect(authStore.refreshAccessToken()).rejects.toThrow('401');
		await vi.advanceTimersByTimeAsync(500);
		await refresh;

		expect(authStore.sessionRefused).toBe(true);
		authStore.setAccessToken(fakeJwt(3600, 'next-login'));
		expect(authStore.sessionRefused).toBe(false);
	});

	it('is not set by a transient failure', async () => {
		const authStore = await loadStore();
		authStore.setAccessToken(fakeJwt());
		fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));

		await expect(authStore.refreshAccessToken()).rejects.toThrow();

		expect(authStore.sessionRefused).toBe(false);
	});

	it('is not set when the user signed out while the refresh ran', async () => {
		const authStore = await loadStore();
		authStore.setAccessToken(fakeJwt());
		let answer = (): void => undefined;
		fetchMock
			.mockImplementationOnce(
				() =>
					new Promise<Response>((resolve) => {
						answer = () => resolve(jsonResponse(401, { message: 'x', rejected: 'fp' }));
					})
			)
			.mockResolvedValueOnce(jsonResponse(401, { message: 'x', rejected: 'fp' }))
			.mockResolvedValueOnce(jsonResponse(200, { cleared: true }));
		const refresh = authStore.refreshAccessToken();
		await vi.waitFor(() => expect(refreshPosts()).toBe(1));
		authStore.logout(); // explicit sign-out: the refusal is expected, not a lost session
		answer();
		await expect(refresh).rejects.toThrow();

		expect(authStore.sessionRefused).toBe(false);
	});
});

// CodeRabbit re-review on #1511: the refresh cookie is shared by all tabs, so after a
// sign-in in another tab a refresh here returns the other identity.
describe('a refresh that returns another identity', () => {
	it('ends the session here: the old profile goes, the new token is not installed', async () => {
		const authStore = await loadStore();
		fetchMock.mockResolvedValueOnce(jsonResponse(200, { access: fakeJwt(3600, 'a', 'u1') }));
		await authStore.refreshAccessToken();
		expect(authStore.user).toEqual({ id: 'u1' });

		vi.mocked(accountMe).mockResolvedValue({ data: { id: 'u2' } } as never);
		fetchMock.mockResolvedValueOnce(jsonResponse(200, { access: fakeJwt(3600, 'b', 'u2') }));
		const generation = authStore.sessionGeneration;
		await expect(authStore.refreshAccessToken()).rejects.toThrow('another account');

		expect(authStore.user).toBeNull();
		expect(authStore.accessToken).toBeNull();
		expect(authStore.identitySwitches).toBe(1);
		expect(authStore.sessionGeneration).toBe(generation + 1);
	});

	it("drops the old identity's profile when it arrives after the switch", async () => {
		const authStore = await loadStore();
		let answerOld = (): void => undefined;
		vi.mocked(accountMe)
			.mockImplementationOnce(
				() =>
					new Promise((resolve) => {
						answerOld = () => resolve({ data: { id: 'u1' } } as never);
					}) as never
			)
			.mockResolvedValueOnce({ data: { id: 'u2' } } as never);
		fetchMock
			.mockResolvedValueOnce(jsonResponse(200, { access: fakeJwt(3600, 'a', 'u1') }))
			.mockResolvedValueOnce(jsonResponse(200, { access: fakeJwt(3600, 'b', 'u2') }));

		const first = authStore.refreshAccessToken(); // u1's profile request stays open
		await vi.waitFor(() => expect(accountMe).toHaveBeenCalledTimes(1));
		await authStore.refreshAccessToken().catch(() => undefined); // the cookie now yields u2
		answerOld();
		await first;

		expect(authStore.user).toBeNull(); // u1's late answer is dropped too
	});

	it('is not a switch when the same user renews', async () => {
		const authStore = await loadStore();
		fetchMock
			.mockResolvedValueOnce(jsonResponse(200, { access: fakeJwt(3600, 'a', 'u1') }))
			.mockResolvedValueOnce(jsonResponse(200, { access: fakeJwt(3600, 'b', 'u1') }));
		await authStore.refreshAccessToken();
		const generation = authStore.sessionGeneration;
		await authStore.refreshAccessToken();

		expect(authStore.identitySwitches).toBe(0);
		expect(authStore.sessionGeneration).toBe(generation);
	});
});
