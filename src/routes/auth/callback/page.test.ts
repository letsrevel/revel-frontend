import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen } from '@testing-library/svelte';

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

	it('renders the confirm step with a hidden token and strips the address bar', () => {
		const spy = vi.spyOn(window.history, 'replaceState');
		const { container } = render(Page, {
			props: {
				data: { confirm: { token: 'tok-1', currentEmail: 'a@b.example' } },
				form: null
			} as never
		});
		expect(screen.getByRole('heading', { name: 'Finish signing in' })).toBeTruthy();
		expect(screen.getByText(/You are signed in as a@b\.example/)).toBeTruthy();
		const form = container.querySelector('form') as HTMLFormElement;
		expect(form.getAttribute('action')).toBe('?/exchange');
		expect((form.querySelector('input[name="token"]') as HTMLInputElement).value).toBe('tok-1');
		expect(screen.getByRole('button', { name: 'Continue signing in' })).toBeTruthy();
		expect(spy).toHaveBeenCalledWith(window.history.state, '', '/auth/callback');
	});

	it('sends at most the origin as referrer', () => {
		render(Page, { props: { data: {}, form: null } as never });
		expect(document.head.querySelector('meta[name="referrer"]')).toHaveAttribute(
			'content',
			'strict-origin'
		);
	});

	it('shows no account note for a guest', () => {
		render(Page, {
			props: { data: { confirm: { token: 't', currentEmail: null } }, form: null } as never
		});
		expect(screen.queryByText(/signed in/i)).toBeNull();
	});

	it('shows the code step when the exchange action returns a 2FA challenge', () => {
		render(Page, {
			props: {
				data: { confirm: { token: 't', currentEmail: null } },
				form: { otp: { tempToken: 'tmp-9', returnUrl: '/events' } }
			} as never
		});
		expect(document.querySelector('input[name="tempToken"]')).toBeTruthy();
		expect(document.querySelector('input[name="token"]')).toBeNull();
	});

	it('shows the code step from form.otp when the load returned nothing (POST re-render)', () => {
		render(Page, {
			props: { data: {}, form: { otp: { tempToken: 'tmp-3', returnUrl: '/x' } } } as never
		});
		expect((document.querySelector('input[name="tempToken"]') as HTMLInputElement).value).toBe(
			'tmp-3'
		);
	});

	it('posts the account that was confirmed with the token', () => {
		const { container } = render(Page, {
			props: {
				data: { confirm: { token: 't', currentEmail: 'a@b.example', expectedUser: 'u1' } },
				form: null
			} as never
		});
		const form = container.querySelector('form') as HTMLFormElement;
		expect((form.querySelector('input[name="expectedUser"]') as HTMLInputElement).value).toBe('u1');
	});

	it('shows the card of form.confirm over the one of the load (session changed)', () => {
		const { container } = render(Page, {
			props: {
				data: { confirm: { token: 'old', currentEmail: null, expectedUser: '' } },
				form: { confirm: { token: 'new', currentEmail: 'now@b.example', expectedUser: 'u2' } }
			} as never
		});
		expect(screen.getByText(/You are signed in as now@b\.example/)).toBeTruthy();
		const form = container.querySelector('form') as HTMLFormElement;
		expect((form.querySelector('input[name="token"]') as HTMLInputElement).value).toBe('new');
		expect((form.querySelector('input[name="expectedUser"]') as HTMLInputElement).value).toBe('u2');
	});
});
