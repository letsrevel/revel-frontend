import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('$lib/api/client', () => ({
	authObtainToken: vi.fn(),
	authObtainTokenWithOtp: vi.fn(),
	accountMe: vi.fn(),
	permissionMyPermissions: vi.fn()
}));

function fakeJwt(userId: string): string {
	const payload = btoa(
		JSON.stringify({ user_id: userId, exp: Math.floor(Date.now() / 1000) + 3600 })
	);
	return `header.${payload}.sig`;
}

function jsonResponse(body: unknown): Response {
	return new Response(JSON.stringify(body), {
		status: 200,
		headers: { 'Content-Type': 'application/json' }
	});
}

const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
	vi.resetModules();
	fetchMock.mockReset();
	vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
	vi.unstubAllGlobals();
});

// A cold load adopts the access cookie (no rotation). The adopt must lose to a
// session swap that lands while it is in flight, as a refresh does.
describe('authStore.loadSessionToken', () => {
	it('adopts the access-cookie token without calling the refresh endpoint', async () => {
		const { authStore } = await import('./auth.svelte');
		const token = fakeJwt('u1');
		fetchMock.mockResolvedValue(jsonResponse({ access: token }));

		await authStore.loadSessionToken();

		expect(authStore.accessToken).toBe(token);
		expect(fetchMock).toHaveBeenCalledTimes(1);
		expect(String(fetchMock.mock.calls[0][0])).toBe('/api/auth/session-token');
		authStore.logout();
	});

	it('asks the server to require the refresh cookie for a renewable session', async () => {
		const { authStore } = await import('./auth.svelte');
		fetchMock.mockResolvedValue(jsonResponse({ access: fakeJwt('u1') }));

		await authStore.loadSessionToken({ renewable: true });

		expect(String(fetchMock.mock.calls[0][0])).toBe('/api/auth/session-token?renewable=1');
		authStore.logout();
	});

	it('drops a stale token when a session swap landed during the fetch', async () => {
		const { authStore } = await import('./auth.svelte');
		let respond: (r: Response) => void = () => undefined;
		fetchMock.mockReturnValue(new Promise<Response>((resolve) => (respond = resolve)));

		const adopting = authStore.loadSessionToken();
		authStore.resetForSwap(); // the next identity bootstraps now
		respond(jsonResponse({ access: fakeJwt('previous-identity') }));
		await adopting;

		expect(authStore.accessToken).toBeNull();
		authStore.logout();
	});
});

describe('authStore.loadSessionToken gate on failure', () => {
	async function isReady(store: { waitForAuthReady: () => Promise<void> }): Promise<boolean> {
		let resolved = false;
		void store.waitForAuthReady().then(() => {
			resolved = true;
		});
		await Promise.resolve();
		await Promise.resolve();
		return resolved;
	}

	it('keeps requests held when the caller falls back to a refresh', async () => {
		const { authStore } = await import('./auth.svelte');
		authStore.markBootstrapPending();
		fetchMock.mockResolvedValue(new Response('{}', { status: 401 }));

		await expect(authStore.loadSessionToken({ renewable: true })).rejects.toThrow();

		expect(await isReady(authStore)).toBe(false);
		authStore.logout();
	});

	it('releases held requests by default (impersonation: no fallback)', async () => {
		const { authStore } = await import('./auth.svelte');
		authStore.markBootstrapPending();
		fetchMock.mockResolvedValue(new Response('{}', { status: 401 }));

		await expect(authStore.loadSessionToken()).rejects.toThrow();

		expect(await isReady(authStore)).toBe(true);
		authStore.logout();
	});
});
