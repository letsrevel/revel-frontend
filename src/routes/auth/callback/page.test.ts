import { describe, it, expect, vi, afterEach } from 'vitest';
import { render } from '@testing-library/svelte';

// DEV SvelteKit throws when this is called before the router starts.
vi.mock('$app/navigation', () => ({
	replaceState: vi.fn(() => {
		throw new Error('Cannot call replaceState(...) before router is initialized');
	})
}));

import Page from './+page.svelte';

afterEach(() => vi.restoreAllMocks());

describe('auth callback page', () => {
	it('strips the spent token with the raw history API', () => {
		const spy = vi.spyOn(window.history, 'replaceState');
		expect(() =>
			render(Page, {
				props: {
					data: { otp: { tempToken: 'tmp-1', returnUrl: '/' } },
					form: null
				} as never
			})
		).not.toThrow();
		expect(spy).toHaveBeenCalledWith(window.history.state, '', '/auth/callback');
	});
});
