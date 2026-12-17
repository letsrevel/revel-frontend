import { render } from '@testing-library/svelte';
import { createRawSnippet, flushSync } from 'svelte';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { goto } from '$app/navigation';
import Layout from './+layout.svelte';

const store = vi.hoisted(() => ({ sessionRefused: false }));
vi.mock('$lib/stores/auth.svelte', () => ({ authStore: store }));
vi.mock('$app/navigation', () => ({ goto: vi.fn() }));
vi.mock('$app/state', () => ({
	page: { url: new URL('https://tenant.example/dashboard?tab=events') }
}));
vi.mock('$lib/components/common/AuthLayout.svelte', async () => ({
	default: (await import('$lib/components/common/__mocks__/StubPlatformFooter.svelte')).default
}));

const children = createRawSnippet(() => ({ render: () => '<main></main>' }));

beforeEach(() => {
	vi.clearAllMocks();
	store.sessionRefused = false;
});

// #1089: an (auth) page whose session the refresh endpoint refused.
describe('(auth) layout: refused session', () => {
	it('sends the user to sign in on the same host, back to this page', () => {
		store.sessionRefused = true;
		render(Layout, { props: { children } });
		flushSync();

		expect(goto).toHaveBeenCalledWith('/login?returnUrl=%2Fdashboard%3Ftab%3Devents', {
			replaceState: true
		});
	});

	it('stays on the page while the session is not refused', () => {
		render(Layout, { props: { children } });
		flushSync();

		expect(goto).not.toHaveBeenCalled();
	});
});
