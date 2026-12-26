import { render } from '@testing-library/svelte';
import { createRawSnippet, flushSync } from 'svelte';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import Layout from './+layout.svelte';
import type { LayoutData } from './$types';
import { authStore } from '$lib/stores/auth.svelte';
import { setBannedWarningSession } from '$lib/components/tickets/banned-holder-warning';

vi.mock('$lib/components/tickets/banned-holder-warning', () => ({
	setBannedWarningSession: vi.fn()
}));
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

const token = (user: string): string =>
	`h.${btoa(JSON.stringify({ user_id: user, exp: 9_999_999_999, jti: user }))}.s`;

// The real store: the point is which of its changes end the warnings.
describe('root layout: lasting staff warnings and the session', () => {
	beforeEach(() => {
		vi.stubGlobal(
			'fetch',
			vi.fn(async () => new Response('{}', { status: 503 }))
		);
		const children = createRawSnippet(() => ({ render: () => '<main id="main-content"></main>' }));
		const auth = {
			hasAccessToken: false,
			hasRefreshToken: false,
			fingerprint: null,
			impersonated: false
		};
		render(Layout, { props: { data: { embed: false, auth } as unknown as LayoutData, children } });
		authStore.setAccessToken(token('a'));
		flushSync();
		vi.mocked(setBannedWarningSession).mockClear();
	});
	afterEach(async () => {
		await authStore.logout();
		vi.unstubAllGlobals();
	});

	it('keeps them when the token is renewed', () => {
		authStore.setAccessToken(token('a2'));
		flushSync();
		expect(setBannedWarningSession).not.toHaveBeenCalledWith(false);
	});

	it.each([
		['the session ends', () => void authStore.logout()],
		['the session is swapped', () => authStore.resetForSwap()]
	])('removes them when %s', (_case, end) => {
		end();
		flushSync();
		expect(setBannedWarningSession).toHaveBeenLastCalledWith(false);
	});
});
