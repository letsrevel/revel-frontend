import { render } from '@testing-library/svelte';
import { createRawSnippet, flushSync } from 'svelte';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { QueryClient } from '@tanstack/svelte-query';
import Layout from './+layout.svelte';
import type { LayoutData } from './$types';
import { identityFingerprint } from '$lib/utils/identity-fingerprint';

const store = vi.hoisted(() => ({
	accessToken: null as string | null,
	initialize: vi.fn(async () => undefined),
	isImpersonated: false,
	sessionGeneration: 1,
	sessionRecoveries: 0,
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
vi.mock('$app/navigation', () => ({ afterNavigate: vi.fn(), goto: vi.fn() }));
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
	store.sessionGeneration = 1;
	store.sessionRecoveries = 0;
	store.refreshAccessToken.mockResolvedValue(undefined);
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
		await recoverThenLoad('user-a');

		await new Promise((resolve) => setTimeout(resolve, 20));
		expect(store.resetForSwap).not.toHaveBeenCalled();
		expect(clear).not.toHaveBeenCalled();
	});

	it('still swaps when the server identity is someone else', async () => {
		await recoverThenLoad('user-b');

		await vi.waitFor(() => expect(store.resetForSwap).toHaveBeenCalledTimes(1));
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
	});
});
