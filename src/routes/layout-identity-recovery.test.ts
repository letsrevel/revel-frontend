import { render } from '@testing-library/svelte';
import { createRawSnippet, flushSync } from 'svelte';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { MutationCache, QueryClient, QueryObserver } from '@tanstack/svelte-query';
import Layout from './+layout.svelte';
import type { LayoutData } from './$types';
import { afterNavigate, beforeNavigate, invalidateAll } from '$app/navigation';
import * as fingerprints from '$lib/utils/identity-fingerprint';
import * as m from '$lib/paraglide/messages.js';
const { identityFingerprint } = fingerprints;

const store = vi.hoisted(() => ({
	accessToken: null as string | null,
	user: null as { id: string } | null,
	initialize: vi.fn(async () => undefined),
	isImpersonated: false,
	sessionGeneration: 1,
	sessionRecoveries: 0,
	identitySwitches: 0,
	loadSessionToken: vi.fn(async () => undefined),
	logout: vi.fn(async () => undefined),
	markBootstrapPending: vi.fn(),
	refreshAccessToken: vi.fn<() => Promise<void>>(),
	resetForSwap: vi.fn(),
	resumeStalledRefresh: vi.fn(),
	setBootstrapState: vi.fn(),
	waitForAuthReady: vi.fn(async () => undefined)
}));
vi.mock('$lib/stores/auth.svelte', () => ({ authStore: store }));
vi.mock('$app/navigation', () => ({
	afterNavigate: vi.fn(),
	beforeNavigate: vi.fn(),
	goto: vi.fn(),
	invalidateAll: vi.fn(async () => undefined)
}));
vi.mock('$app/state', () => ({ page: { data: {} } }));
vi.mock('mode-watcher', async () => ({
	ModeWatcher: (await import('$lib/components/common/__mocks__/StubPlatformFooter.svelte')).default
}));
for (const path of [
	'$lib/components/brand/OrgBrandStyle.svelte',
	'$lib/components/common/DemoBanner.svelte',
	'$lib/components/common/ImpersonationBanner.svelte',
	'$lib/components/common/MaintenanceBanner.svelte'
]) {
	vi.doMock(path, async () => ({
		default: (await import('$lib/components/common/__mocks__/StubPlatformFooter.svelte')).default
	}));
}

function jwtFor(userId: string): string {
	return `h.${btoa(JSON.stringify({ user_id: userId, exp: 9_999_999_999 }))}.s`;
}

interface Auth {
	hasAccessToken: boolean;
	hasRefreshToken: boolean;
	fingerprint: string | null;
	impersonated: boolean;
}

const children = createRawSnippet(() => ({ render: () => '<main id="main-content"></main>' }));
// Partial LayoutData: the auth effects read only `embed` and `auth`.
const asData = (auth: Auth): LayoutData => ({ embed: false, auth }) as unknown as LayoutData;

beforeEach(() => {
	vi.clearAllMocks();
	store.accessToken = null;
	store.user = null;
	store.sessionGeneration = 1;
	store.sessionRecoveries = 0;
	store.identitySwitches = 0;
	store.refreshAccessToken.mockResolvedValue(undefined);
});

afterEach(() => {
	vi.restoreAllMocks();
});

// #1500 case 6: the SSR had no usable access cookie (fingerprint null), the browser
// recovered the session itself, and a later load sees the access cookie again.
describe('root layout: server identity appears after a client-side recovery', () => {
	async function recoverThenLoad(serverUser: string): Promise<void> {
		store.accessToken = jwtFor('user-a'); // recovered in memory
		const view = render(Layout, {
			props: {
				data: asData({
					hasAccessToken: false,
					hasRefreshToken: true,
					fingerprint: null,
					impersonated: false
				}),
				children
			}
		});
		flushSync();
		const fingerprint = await identityFingerprint(serverUser, { isImpersonated: false });
		await view.rerender({
			data: asData({
				hasAccessToken: true,
				hasRefreshToken: true,
				fingerprint,
				impersonated: false
			}),
			children
		});
		flushSync();
	}

	it('keeps the session and the cache when it is the same identity', async () => {
		const clear = vi.spyOn(QueryClient.prototype, 'clear');
		const compare = vi.spyOn(fingerprints, 'tokenFingerprint');
		await recoverThenLoad('user-a');

		// Wait for the comparison itself, then let the decision after it run.
		await vi.waitFor(() => expect(compare).toHaveBeenCalledTimes(1));
		await compare.mock.results[0].value;
		await new Promise((resolve) => setTimeout(resolve, 0));
		expect(store.resetForSwap).not.toHaveBeenCalled();
		expect(clear).not.toHaveBeenCalled();
	});

	it('compares the current token when a renewal replaced it during the check', async () => {
		const compare = vi.spyOn(fingerprints, 'tokenFingerprint');
		let release = (): void => undefined;
		compare.mockImplementationOnce(async () => {
			await new Promise<void>((resolve) => (release = resolve));
			return identityFingerprint('user-a', { isImpersonated: false }); // the old token's identity
		});
		await recoverThenLoad('user-a');
		await vi.waitFor(() => expect(compare).toHaveBeenCalledTimes(1));
		store.accessToken = jwtFor('user-b'); // the renewal came back for another identity
		release();

		await vi.waitFor(() => expect(store.resetForSwap).toHaveBeenCalledTimes(1));
	});

	// CodeRabbit re-review on #1511: another tab signed in as B, and a renewal in this
	// tab already installed B's token while A's profile is still loaded.
	it('swaps when the token matches the server but the loaded profile is another user', async () => {
		const clear = vi.spyOn(QueryClient.prototype, 'clear');
		store.user = { id: 'user-a' };
		store.accessToken = jwtFor('user-b');
		const view = render(Layout, {
			props: {
				data: asData({
					hasAccessToken: false,
					hasRefreshToken: true,
					fingerprint: null,
					impersonated: false
				}),
				children
			}
		});
		flushSync();
		const fingerprint = await identityFingerprint('user-b', { isImpersonated: false });
		await view.rerender({
			data: asData({
				hasAccessToken: true,
				hasRefreshToken: true,
				fingerprint,
				impersonated: false
			}),
			children
		});
		flushSync();

		await vi.waitFor(() => expect(store.resetForSwap).toHaveBeenCalledTimes(1));
		expect(clear).toHaveBeenCalled();
	});

	it('swaps when the fingerprint cannot be computed', async () => {
		vi.spyOn(fingerprints, 'tokenFingerprint').mockRejectedValueOnce(new Error('no crypto'));
		await recoverThenLoad('user-a');

		await vi.waitFor(() => expect(store.resetForSwap).toHaveBeenCalledTimes(1));
	});

	it('still swaps when the server identity is someone else', async () => {
		await recoverThenLoad('user-b');

		await vi.waitFor(() => expect(store.resetForSwap).toHaveBeenCalledTimes(1));
	});
});

// #1519: the server page data identified A, a retry in this tab installed B's token
// (another tab signed in as B), and the reloaded page data now reports B. The token
// in memory already is B's: keep it instead of resetting and bootstrapping again.
describe('root layout: server identity changes to the token already in memory', () => {
	/**
	 * Wait until every fingerprint the layout started has resolved, and the layout's
	 * own `.then` (registered first on the same promise) has stored it.
	 */
	let compare: ReturnType<typeof vi.spyOn<typeof fingerprints, 'tokenFingerprint'>>;
	// The keep path loads the page again (#1519): observe it instead of navigating jsdom.
	const original = window.location;
	let replace: ReturnType<typeof vi.fn>;
	let assign: ReturnType<typeof vi.fn>;
	beforeEach(() => {
		compare = vi.spyOn(fingerprints, 'tokenFingerprint');
		replace = vi.fn();
		assign = vi.fn();
		// Like the real store: logout() clears the token in memory at once.
		store.logout.mockImplementation(async () => {
			store.accessToken = null;
		});
		Object.defineProperty(window, 'location', {
			configurable: true,
			value: { ...original, href: 'https://app.example/admin/waitlist?page=2#top', replace, assign }
		});
	});
	afterEach(() => {
		Object.defineProperty(window, 'location', { configurable: true, value: original });
		store.logout.mockImplementation(async () => undefined);
	});
	const settle = async (): Promise<void> => {
		await Promise.all(compare.mock.results.map((r) => r.value));
	};
	const serverData = (fingerprint: string): LayoutData =>
		asData({ hasAccessToken: true, hasRefreshToken: true, fingerprint, impersonated: false });

	/** Server says `from`; then the token in memory becomes `token`; then the server says `to`. */
	async function changeServerIdentity(from: string, token: string, to: string): Promise<void> {
		const fpFrom = await identityFingerprint(from, { isImpersonated: false });
		const fpTo = await identityFingerprint(to, { isImpersonated: false });
		const view = render(Layout, { props: { data: serverData(fpFrom), children } });
		flushSync();
		store.accessToken = jwtFor(token); // installed by a retry, nothing to compare with
		await view.rerender({ data: serverData(fpFrom), children }); // the token change re-runs the effect
		flushSync();
		await settle(); // the token's fingerprint (an async digest) is ready
		await view.rerender({ data: serverData(fpTo), children });
		flushSync();
	}

	it('keeps the server session when the token already is the new identity', async () => {
		await changeServerIdentity('user-a', 'user-b', 'user-b');

		expect(store.resetForSwap).not.toHaveBeenCalled(); // no reset of the token
		expect(store.loadSessionToken).toHaveBeenCalledTimes(1); // and no second bootstrap
		expect(store.refreshAccessToken).not.toHaveBeenCalled(); // or renewal
	});

	it('swaps at once when the token is the previous identity', async () => {
		await changeServerIdentity('user-a', 'user-a', 'user-b');

		expect(store.resetForSwap).toHaveBeenCalledTimes(1); // synchronously, as before
	});

	it('swaps when the token matches but another profile is loaded', async () => {
		store.user = { id: 'user-a' };
		await changeServerIdentity('user-a', 'user-b', 'user-b');

		expect(store.resetForSwap).toHaveBeenCalledTimes(1);
	});

	it('swaps when the same user changes impersonation state', async () => {
		const fpOther = await identityFingerprint('user-c', { isImpersonated: false });
		const fpImpersonated = await identityFingerprint('user-a', {
			isImpersonated: true,
			impersonatedById: 'admin-1'
		});
		const view = render(Layout, { props: { data: serverData(fpOther), children } });
		flushSync();
		store.accessToken = jwtFor('user-a'); // user-a, but not impersonated
		await view.rerender({ data: serverData(fpOther), children });
		flushSync();
		await settle();
		// The server now reports user-a impersonated: the same user id, another identity.
		await view.rerender({ data: serverData(fpImpersonated), children });
		flushSync();

		expect(store.resetForSwap).toHaveBeenCalledTimes(1);
		expect(store.logout).not.toHaveBeenCalled(); // not the keep path
	});

	/** The layout's own QueryClient (the provider mounts it), with one active query of A's data. */
	function seedActiveQuery(): { client: () => QueryClient } {
		const mount = QueryClient.prototype.mount;
		const spy = vi.spyOn(QueryClient.prototype, 'mount').mockImplementation(function (
			this: QueryClient
		) {
			this.setQueryData(['waitlist'], [{ email: 'a@example.test' }]); // rendered for A
			new QueryObserver(this, {
				queryKey: ['waitlist'],
				queryFn: () => new Promise<never>(() => undefined),
				staleTime: Infinity
			}).subscribe(() => undefined); // mounted: an active query
			mount.call(this);
		});
		return { client: () => spy.mock.contexts[0] as QueryClient };
	}

	// No cache operation reaches everything the page holds for A: a query reset restores
	// its first-render data (SSR-seeded initialData), and component state and form drafts
	// are outside the cache. Only a full load starts clean, so that is what must happen.
	it('loads the page again, so no data or draft of the previous identity survives', async () => {
		const seeded = seedActiveQuery();
		const clearMutations = vi.spyOn(MutationCache.prototype, 'clear');
		await changeServerIdentity('user-a', 'user-b', 'user-b');

		expect(store.resetForSwap).not.toHaveBeenCalled(); // the session itself is kept
		expect(replace).toHaveBeenCalledTimes(1); // a full load (a GET), not a client update
		expect(replace).toHaveBeenCalledWith('https://app.example/admin/waitlist?page=2');
		expect(seeded.client().getQueryData(['waitlist'])).toBeUndefined();
		expect(clearMutations).toHaveBeenCalled(); // no callback of A's mutations runs
	});

	// A cancelled reload (an unsaved-changes prompt) keeps the page of the previous
	// account open: it must hold no token, so a submitted draft can't act as the new one.
	it('drops the token from memory before the reload, and says so if the reload is cancelled', async () => {
		const sonner = await import('svelte-sonner');
		const warning = vi.spyOn(sonner.toast, 'warning');
		await changeServerIdentity('user-a', 'user-b', 'user-b');

		expect(store.logout).toHaveBeenCalledTimes(1);
		expect(store.logout.mock.invocationCallOrder[0]).toBeLessThan(
			replace.mock.invocationCallOrder[0]
		);
		await vi.waitFor(() => expect(warning).toHaveBeenCalledTimes(1));
		const [title, options] = warning.mock.calls[0];
		expect(title).toBe(m['memberInvite.sessionExpiredTitle']());
		expect(options).toMatchObject({
			description: m['eventEditor.staleKeepHint'](),
			action: { label: m['eventEditor.staleReload']() }
		});
	});

	it('turns a later client-side navigation into a full load', async () => {
		await changeServerIdentity('user-a', 'user-b', 'user-b');
		const [callback] = vi.mocked(beforeNavigate).mock.lastCall ?? [];
		if (!callback) throw new Error('the layout registered no beforeNavigate callback');
		const cancel = vi.fn();
		callback({
			to: { url: new URL('https://app.example/account/settings') },
			willUnload: false,
			cancel
		} as unknown as Parameters<typeof callback>[0]);

		expect(cancel).toHaveBeenCalledTimes(1);
		expect(assign).toHaveBeenCalledWith('https://app.example/account/settings');
	});

	it('does not reload when it swaps instead', async () => {
		await changeServerIdentity('user-a', 'user-a', 'user-b');

		expect(store.resetForSwap).toHaveBeenCalledTimes(1);
		expect(replace).not.toHaveBeenCalled();
	});

	it('swaps when the token changed again before the server identity did', async () => {
		const fpA = await identityFingerprint('user-a', { isImpersonated: false });
		const fpB = await identityFingerprint('user-b', { isImpersonated: false });
		const view = render(Layout, { props: { data: serverData(fpA), children } });
		flushSync();
		store.accessToken = jwtFor('user-b');
		await view.rerender({ data: serverData(fpA), children });
		flushSync();
		await settle(); // the token's fingerprint (an async digest) is ready
		// Not yet compared: the checked fingerprint belongs to the previous token.
		store.accessToken = `${jwtFor('user-b')}x`;
		await view.rerender({ data: serverData(fpB), children });
		flushSync();

		expect(store.resetForSwap).toHaveBeenCalledTimes(1);
	});
});

// #1500 case 4: queries that failed during a cold load without a token refetch.
describe('root layout: session restored by a refresh retry', () => {
	it('invalidates the query cache when the store reports a recovery', async () => {
		const invalidate = vi.spyOn(QueryClient.prototype, 'invalidateQueries');
		store.sessionRecoveries = 1;
		render(Layout, {
			props: {
				data: asData({
					hasAccessToken: false,
					hasRefreshToken: false,
					fingerprint: null,
					impersonated: false
				}),
				children
			}
		});
		flushSync();

		expect(invalidate).toHaveBeenCalled();
		expect(invalidateAll).toHaveBeenCalled();
	});

	it('does not invalidate without a recovery', () => {
		const invalidate = vi.spyOn(QueryClient.prototype, 'invalidateQueries');
		render(Layout, {
			props: {
				data: asData({
					hasAccessToken: false,
					hasRefreshToken: false,
					fingerprint: null,
					impersonated: false
				}),
				children
			}
		});
		flushSync();

		expect(invalidate).not.toHaveBeenCalled();
		expect(invalidateAll).not.toHaveBeenCalled();
	});
});

// #1500 case 5: automatic retries stopped after repeated server errors; a navigation renews.
describe('root layout: navigation', () => {
	it('asks the store to renew a stalled refresh after each navigation', () => {
		render(Layout, {
			props: {
				data: asData({
					hasAccessToken: false,
					hasRefreshToken: false,
					fingerprint: null,
					impersonated: false
				}),
				children
			}
		});
		const callback = vi.mocked(afterNavigate).mock.calls[0][0];
		callback({} as Parameters<typeof callback>[0]);

		expect(store.resumeStalledRefresh).toHaveBeenCalledTimes(1);
	});
});

describe('root layout: a refresh returned another identity', () => {
	it('clears the caches, then loads the page again with a GET', () => {
		const clear = vi.spyOn(QueryClient.prototype, 'clear');
		const reload = vi.fn();
		const original = window.location;
		Object.defineProperty(window, 'location', {
			configurable: true,
			value: { ...original, href: 'https://app.example/dashboard', replace: reload }
		});
		try {
			store.identitySwitches = 1;
			render(Layout, {
				props: {
					data: asData({
						hasAccessToken: false,
						hasRefreshToken: false,
						fingerprint: null,
						impersonated: false
					}),
					children
				}
			});
			flushSync();

			expect(reload).toHaveBeenCalledWith('https://app.example/dashboard');
			expect(clear).toHaveBeenCalled();
			expect(clear.mock.invocationCallOrder[0]).toBeLessThan(reload.mock.invocationCallOrder[0]);
		} finally {
			Object.defineProperty(window, 'location', { configurable: true, value: original });
		}
	});

	it('drops the fragment, so the replace loads the page instead of scrolling', async () => {
		const sonner = await import('svelte-sonner');
		const warning = vi.spyOn(sonner.toast, 'warning');
		const replace = vi.fn();
		const original = window.location;
		Object.defineProperty(window, 'location', {
			configurable: true,
			value: { ...original, href: 'https://app.example/dashboard?tab=a#main-content', replace }
		});
		try {
			store.identitySwitches = 1;
			render(Layout, {
				props: {
					data: asData({
						hasAccessToken: false,
						hasRefreshToken: false,
						fingerprint: null,
						impersonated: false
					}),
					children
				}
			});
			flushSync();

			expect(replace).toHaveBeenCalledWith('https://app.example/dashboard?tab=a');
			// If the user stays (an unsaved-changes prompt), the tab says it is signed out.
			await vi.waitFor(() => expect(warning).toHaveBeenCalledTimes(1));
		} finally {
			Object.defineProperty(window, 'location', { configurable: true, value: original });
		}
	});

	it('does not reload without a switch', () => {
		const reload = vi.fn();
		const original = window.location;
		Object.defineProperty(window, 'location', {
			configurable: true,
			value: { ...original, href: 'https://app.example/dashboard', replace: reload }
		});
		try {
			render(Layout, {
				props: {
					data: asData({
						hasAccessToken: false,
						hasRefreshToken: false,
						fingerprint: null,
						impersonated: false
					}),
					children
				}
			});
			flushSync();

			expect(reload).not.toHaveBeenCalled();
		} finally {
			Object.defineProperty(window, 'location', { configurable: true, value: original });
		}
	});
});

describe('root layout: navigation after an identity switch', () => {
	function navigateTo(href: string): { cancel: ReturnType<typeof vi.fn> } {
		const callback = vi.mocked(beforeNavigate).mock.calls[0][0];
		const cancel = vi.fn();
		callback({ to: { url: new URL(href) }, willUnload: false, cancel } as unknown as Parameters<
			typeof callback
		>[0]);
		return { cancel };
	}

	function renderLayout(): void {
		render(Layout, {
			props: {
				data: asData({
					hasAccessToken: false,
					hasRefreshToken: false,
					fingerprint: null,
					impersonated: false
				}),
				children
			}
		});
		flushSync();
	}

	it('turns a client-side navigation into a full load once the document is stale', () => {
		const assign = vi.fn();
		const original = window.location;
		Object.defineProperty(window, 'location', {
			configurable: true,
			value: { ...original, href: 'https://app.example/a', replace: vi.fn(), assign }
		});
		try {
			store.identitySwitches = 1;
			renderLayout();
			const { cancel } = navigateTo('https://app.example/account/settings');

			expect(cancel).toHaveBeenCalledTimes(1);
			expect(assign).toHaveBeenCalledWith('https://app.example/account/settings');
		} finally {
			Object.defineProperty(window, 'location', { configurable: true, value: original });
		}
	});

	it('leaves client-side navigation alone without a switch', () => {
		renderLayout();
		const { cancel } = navigateTo('https://app.example/account/settings');

		expect(cancel).not.toHaveBeenCalled();
	});
});
