import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// The real store and the real API client; only the network is faked. The refresh
// cookie is shared by all tabs: after a sign-in as another account in another tab,
// a refresh here returns that account. This document must never use its token, also
// when the user stays on the page (an unsaved-changes prompt cancels the reload).

vi.mock('$lib/utils/seat-holds', () => ({
	hasAnonymousHolds: vi.fn(() => false),
	releaseAnonymousHolds: vi.fn(async () => undefined)
}));

function jwtFor(userId: string, jti: string): string {
	const payload = btoa(
		JSON.stringify({ user_id: userId, jti, exp: Math.floor(Date.now() / 1000) + 3600 })
	);
	return `header.${payload}.sig`;
}

const TOKEN_A = jwtFor('user-a', 'a1');
const TOKEN_B = jwtFor('user-b', 'b1');

const fetchMock = vi.fn<typeof fetch>();

function urlOf(input: RequestInfo | URL): string {
	if (typeof input === 'string') return input;
	return input instanceof URL ? input.href : input.url;
}

function bearerOf(input: RequestInfo | URL, init?: RequestInit): string | null {
	const headers = input instanceof Request ? input.headers : new Headers(init?.headers);
	return headers.get('Authorization');
}

/** Requests that went to `pathPart`, with the bearer each carried. */
function sent(pathPart: string): Array<string | null> {
	return fetchMock.mock.calls
		.filter(([input]) => urlOf(input).includes(pathPart))
		.map(([input, init]) => bearerOf(input, init));
}

function refreshPosts(): number {
	return fetchMock.mock.calls.filter(([input]) => urlOf(input).endsWith('/api/auth/refresh'))
		.length;
}

type Store = (typeof import('./auth.svelte'))['authStore'];
let current: Store | null = null;

async function load(): Promise<{ store: Store; client: typeof import('$lib/api/client') }> {
	const client = await import('$lib/api/client');
	current = (await import('./auth.svelte')).authStore;
	return { store: current, client };
}

/** Signed in as A in this tab; the shared refresh cookie now yields B. */
async function signedInAsAThenSwitch(store: Store): Promise<void> {
	fetchMock.mockImplementation(async (input) => {
		const url = urlOf(input);
		if (url.endsWith('/api/auth/refresh')) {
			return refreshPosts() === 1
				? Response.json({ access: TOKEN_A })
				: Response.json({ access: TOKEN_B });
		}
		if (url.includes('/api/account/me')) return Response.json({ id: 'user-a' });
		if (url.includes('/permissions')) return Response.json({});
		return Response.json({ ok: true });
	});
	await store.refreshAccessToken(); // A
	expect(store.user).toEqual({ id: 'user-a' });
	await store.refreshAccessToken().catch(() => undefined); // the cookie now yields B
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

describe('a refresh that returns another account', () => {
	it('never installs the other account: the session ends here and the switch is reported', async () => {
		const { store } = await load();
		await signedInAsAThenSwitch(store);

		expect(store.accessToken).toBeNull();
		expect(store.user).toBeNull();
		expect(store.identitySwitches).toBe(1);
	});

	it('after "stay", an authenticated write goes out with no bearer, never the new one', async () => {
		const { store, client } = await load();
		await signedInAsAThenSwitch(store);

		await client.accountUpdateProfile({ body: { first_name: 'Ada' } as never });

		const writes = sent('/api/account/me');
		const lastWrite = writes[writes.length - 1];
		expect(lastWrite).toBeNull();
		expect(writes).not.toContain(`Bearer ${TOKEN_B}`);
	});

	it('after "stay", an in-page navigation does not bootstrap the other account', async () => {
		const { store } = await load();
		await signedInAsAThenSwitch(store);
		const before = refreshPosts();

		// What the root layout's bootstrap does when new page data shows a session.
		await expect(store.refreshAccessToken()).rejects.toThrow('sign-out');

		expect(refreshPosts()).toBe(before);
		expect(store.accessToken).toBeNull();
	});

	it('a save already in flight keeps its own token and is not replayed with the new one', async () => {
		const { store, client } = await load();
		let answerSave = (): void => undefined;
		fetchMock.mockImplementation(async (input) => {
			const url = urlOf(input);
			if (url.endsWith('/api/auth/refresh')) {
				return Response.json({ access: refreshPosts() === 1 ? TOKEN_A : TOKEN_B });
			}
			if (url.includes('/permissions')) return Response.json({});
			if (input instanceof Request && input.method === 'PUT') {
				return new Promise<Response>((resolve) => {
					answerSave = () => resolve(new Response(null, { status: 401 }));
				});
			}
			return Response.json({ id: 'user-a' });
		});
		await store.refreshAccessToken(); // signed in as A

		const save = client.accountUpdateProfile({ body: { first_name: 'Ada' } as never });
		await vi.waitFor(() => expect(sent('/api/account/me')).toContain(`Bearer ${TOKEN_A}`));
		await store.refreshAccessToken().catch(() => undefined); // the switch to B lands
		answerSave(); // the save's own 401 arrives after the switch
		const { response } = await save;

		expect(response?.status).toBe(401);
		expect(sent('/api/account/me')).not.toContain(`Bearer ${TOKEN_B}`);
	});
});
