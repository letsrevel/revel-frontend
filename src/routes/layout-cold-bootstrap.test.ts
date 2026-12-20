import { render } from '@testing-library/svelte';
import { createRawSnippet, flushSync } from 'svelte';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import Layout from './+layout.svelte';
import type { LayoutData } from './$types';
import { identityFingerprint } from '$lib/utils/identity-fingerprint';

const store = vi.hoisted(() => ({
	accessToken: null as string | null,
	user: null as { id: string } | null,
	initialize: vi.fn(async () => undefined),
	isImpersonated: false,
	sessionGeneration: 1,
	sessionRecoveries: 0,
	identitySwitches: 0,
	loadSessionToken: vi.fn<() => Promise<void>>(),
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

interface Auth {
	hasAccessToken: boolean;
	hasRefreshToken: boolean;
	fingerprint: string | null;
	impersonated: boolean;
}

const children = createRawSnippet(() => ({ render: () => '<main id="main-content"></main>' }));

function renderCold(auth: Auth): void {
	// Partial LayoutData: the auth effects read only `embed` and `auth`.
	const data = { embed: false, auth } as unknown as LayoutData;
	render(Layout, { props: { data, children } });
	flushSync();
}

function jwtFor(userId: string): string {
	return `h.${btoa(JSON.stringify({ user_id: userId, exp: 9_999_999_999 }))}.s`;
}

/** Let the bootstrap's promise chain (adopt -> fallback -> initialize) run. */
async function settle(): Promise<void> {
	await vi.waitFor(() => expect(store.setBootstrapState).toHaveBeenCalledWith('settled'));
}

beforeEach(() => {
	localStorage.clear();
	vi.clearAllMocks();
	store.accessToken = null;
	store.user = null;
	store.isImpersonated = false;
	store.identitySwitches = 0;
	store.loadSessionToken.mockResolvedValue(undefined);
	store.refreshAccessToken.mockResolvedValue(undefined);
});

// A cold load must not rotate the refresh token while the access cookie is still
// valid: a rotation cut off by iOS suspending Safari signed users out.
describe('root layout: cold bootstrap', () => {
	it('adopts a valid access cookie without a refresh', async () => {
		renderCold({
			hasAccessToken: true,
			hasRefreshToken: true,
			fingerprint: 'fp',
			impersonated: false
		});
		await settle();

		expect(store.loadSessionToken).toHaveBeenCalledTimes(1);
		expect(store.refreshAccessToken).not.toHaveBeenCalled();
		expect(store.initialize).toHaveBeenCalledTimes(1);
	});

	it('falls back to a refresh when adopting the access cookie fails', async () => {
		store.loadSessionToken.mockRejectedValue(new Error('Session token bootstrap failed: 401'));
		renderCold({
			hasAccessToken: true,
			hasRefreshToken: true,
			fingerprint: 'fp',
			impersonated: false
		});
		await settle();

		expect(store.loadSessionToken).toHaveBeenCalledTimes(1);
		// Requests stay held through the fallback instead of going out anonymously.
		expect(store.loadSessionToken).toHaveBeenCalledWith({ renewable: true });
		expect(store.refreshAccessToken).toHaveBeenCalledTimes(1);
		expect(store.initialize).toHaveBeenCalledTimes(1);
	});

	it('does not fall back to a refresh for an impersonation session', async () => {
		store.loadSessionToken.mockRejectedValue(new Error('Session token bootstrap failed: 401'));
		renderCold({
			hasAccessToken: true,
			hasRefreshToken: false,
			fingerprint: 'fp',
			impersonated: true
		});
		await settle();

		expect(store.loadSessionToken).toHaveBeenCalledWith({ renewable: false });
		expect(store.refreshAccessToken).not.toHaveBeenCalled();
		expect(store.initialize).not.toHaveBeenCalled();
	});

	// Two tabs: another tab's rotation got no response, so the cookie may hold a
	// token the backend already spent. Present it inside the grace window.
	it('refreshes instead of adopting right after a refresh lost its response', async () => {
		localStorage.setItem('revel-refresh-pending', String(Date.now()));
		renderCold({
			hasAccessToken: true,
			hasRefreshToken: true,
			fingerprint: 'fp',
			impersonated: false
		});
		await settle();

		expect(store.refreshAccessToken).toHaveBeenCalledTimes(1);
		expect(store.loadSessionToken).not.toHaveBeenCalled();
	});

	it('adopts again once the grace window is over', async () => {
		localStorage.setItem('revel-refresh-pending', String(Date.now() - 60_000));
		renderCold({
			hasAccessToken: true,
			hasRefreshToken: true,
			fingerprint: 'fp',
			impersonated: false
		});
		await settle();

		expect(store.loadSessionToken).toHaveBeenCalledTimes(1);
		expect(store.refreshAccessToken).not.toHaveBeenCalled();
	});

	it('still adopts an impersonation session after a lost refresh (it cannot refresh)', async () => {
		localStorage.setItem('revel-refresh-pending', String(Date.now()));
		renderCold({
			hasAccessToken: true,
			hasRefreshToken: false,
			fingerprint: 'fp',
			impersonated: true
		});
		await settle();

		expect(store.loadSessionToken).toHaveBeenCalledTimes(1);
		expect(store.refreshAccessToken).not.toHaveBeenCalled();
	});

	it('still refreshes when only the refresh cookie is left', async () => {
		renderCold({
			hasAccessToken: false,
			hasRefreshToken: true,
			fingerprint: null,
			impersonated: false
		});
		await settle();

		expect(store.refreshAccessToken).toHaveBeenCalledTimes(1);
		expect(store.loadSessionToken).not.toHaveBeenCalled();
	});

	// The access cookie changed between the SSR and the session-token fetch (a
	// sign-in as someone else in another tab). The store was empty, so the
	// bootstrap adopts the token without comparing identities, exactly as the
	// refresh path did before (it had nothing to compare against on a cold load
	// either). This pins the bootstrap only: the identity effects that run when
	// the server fingerprint changes are unchanged and covered in
	// layout-identity-recovery.test.ts (this store stub is not reactive).
	it("bootstraps another user's token without an identity comparison, as before", async () => {
		const ssrFingerprint = await identityFingerprint('user-a', { isImpersonated: false });
		store.loadSessionToken.mockImplementation(async () => {
			store.accessToken = jwtFor('user-b');
		});
		renderCold({
			hasAccessToken: true,
			hasRefreshToken: true,
			fingerprint: ssrFingerprint,
			impersonated: false
		});
		await settle();

		expect(store.loadSessionToken).toHaveBeenCalledTimes(1);
		expect(store.refreshAccessToken).not.toHaveBeenCalled();
		expect(store.resetForSwap).not.toHaveBeenCalled();
		expect(store.logout).not.toHaveBeenCalled();
		expect(store.identitySwitches).toBe(0);
		expect(store.initialize).toHaveBeenCalledTimes(1);
	});
});
