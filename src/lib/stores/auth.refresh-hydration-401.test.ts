import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// The real store and the real API client (with its 401 interceptor); only the
// network is faked. #1501: a refresh whose hydration call (/api/account/me) gets
// a 401 must not wait forever on itself.

vi.mock('$lib/utils/seat-holds', () => ({
	hasAnonymousHolds: vi.fn(() => false),
	releaseAnonymousHolds: vi.fn(async () => undefined)
}));

function fakeJwt(jti: string, userId = 'u1'): string {
	const payload = btoa(
		JSON.stringify({ user_id: userId, jti, exp: Math.floor(Date.now() / 1000) + 3600 })
	);
	return `header.${payload}.sig`;
}

const fetchMock = vi.fn<typeof fetch>();

type Store = (typeof import('./auth.svelte'))['authStore'];
let current: Store | null = null;

function urlOf(input: RequestInfo | URL): string {
	if (typeof input === 'string') return input;
	return input instanceof URL ? input.href : input.url;
}

/** Route the faked network: refresh answers come from `refreshes`, /me from `meStatuses`. */
function routeNetwork(refreshes: string[], meStatuses: number[]): void {
	fetchMock.mockImplementation(async (input) => {
		const url = urlOf(input);
		if (url.endsWith('/api/auth/refresh')) {
			const access = refreshes.shift();
			return access
				? Response.json({ access })
				: Response.json({ message: 'x', rejected: 'fp' }, { status: 401 });
		}
		if (url.includes('/api/account/me')) {
			const status = meStatuses.shift() ?? 200;
			return status === 200 ? Response.json({ id: 'u1' }) : new Response(null, { status });
		}
		if (url.includes('/permissions')) return Response.json({});
		return new Response(null, { status: 404 });
	});
}

/** Settles within `ms`, or reports 'hang'. */
async function outcome(promise: Promise<unknown>, ms = 2_000): Promise<string> {
	const timeout = new Promise<string>((resolve) => setTimeout(() => resolve('hang'), ms));
	return Promise.race([
		promise.then(
			() => 'resolved',
			() => 'rejected'
		),
		timeout
	]);
}

beforeEach(() => {
	vi.resetModules();
	fetchMock.mockReset();
	vi.stubGlobal('fetch', fetchMock);
});

afterEach(async () => {
	await current?.logout();
	current = null;
	vi.unstubAllGlobals();
});

async function load(): Promise<{ store: Store; client: typeof import('$lib/api/client') }> {
	const client = await import('$lib/api/client');
	current = (await import('./auth.svelte')).authStore;
	return { store: current, client };
}

describe('refresh whose hydration gets a 401 (#1501)', () => {
	it('recovers: the 401 handler renews again and the profile loads', async () => {
		const { store } = await load();
		routeNetwork([fakeJwt('a'), fakeJwt('b')], [401, 200]);

		expect(await outcome(store.refreshAccessToken())).toBe('resolved');

		expect(store.isAuthenticated).toBe(true);
		expect(store.user).toEqual({ id: 'u1' });
	});

	it('ends the session when the profile keeps answering 401, and does not wedge later calls', async () => {
		const { store, client } = await load();
		routeNetwork([fakeJwt('a'), fakeJwt('b')], [401, 401]);

		expect(await outcome(store.refreshAccessToken())).not.toBe('hang');
		expect(store.isAuthenticated).toBe(false);

		// The 401 handler released its lock: a later signed-in call that gets a 401
		// is not left waiting in its queue.
		store.setAccessToken(fakeJwt('c'));
		routeNetwork([fakeJwt('d')], [401, 200]);
		expect(await outcome(client.accountMe())).toBe('resolved');
	});
});
