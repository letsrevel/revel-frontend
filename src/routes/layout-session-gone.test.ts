import { render } from '@testing-library/svelte';
import { createRawSnippet, flushSync } from 'svelte';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import Layout from './+layout.svelte';
import type { LayoutData } from './$types';

const store = vi.hoisted(() => ({
	accessToken: 'in-memory-token' as string | null,
	initialize: vi.fn(async () => undefined),
	isImpersonated: false,
	loadSessionToken: vi.fn(async () => undefined),
	logout: vi.fn(async () => undefined),
	markBootstrapPending: vi.fn(),
	refreshAccessToken: vi.fn<() => Promise<void>>(),
	resetForSwap: vi.fn(),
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

function renderWithServerAuth(hasRefreshToken: boolean): void {
	const children = createRawSnippet(() => ({ render: () => '<main id="main-content"></main>' }));
	const auth = { hasAccessToken: false, hasRefreshToken, fingerprint: null, impersonated: false };
	// Partial LayoutData: the auth effect reads only `embed` and `auth`.
	render(Layout, { props: { data: { embed: false, auth } as unknown as LayoutData, children } });
	flushSync();
}

beforeEach(() => {
	vi.clearAllMocks();
	store.accessToken = 'in-memory-token';
	store.isImpersonated = false;
	store.refreshAccessToken.mockResolvedValue(undefined);
});

// #1496: the server dropped the access cookie (an SSR refresh failed, for example
// during a backend blip) while the client still holds a token.
describe('root layout: server access cookie gone', () => {
	it('lets a refresh decide while the refresh cookie is still there', () => {
		renderWithServerAuth(true);

		expect(store.refreshAccessToken).toHaveBeenCalledTimes(1);
		expect(store.logout).not.toHaveBeenCalled();
	});

	it('logs out when the refresh cookie is gone too (a real logout)', () => {
		renderWithServerAuth(false);

		expect(store.logout).toHaveBeenCalledTimes(1);
		expect(store.refreshAccessToken).not.toHaveBeenCalled();
	});

	it('logs out an impersonation session (it cannot be refreshed)', () => {
		store.isImpersonated = true;
		renderWithServerAuth(true);

		expect(store.logout).toHaveBeenCalledTimes(1);
		expect(store.refreshAccessToken).not.toHaveBeenCalled();
	});
});
