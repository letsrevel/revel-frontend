import { render, screen } from '@testing-library/svelte';
import { describe, it, expect, vi } from 'vitest';
import * as m from '$lib/paraglide/messages.js';

vi.mock('$lib/seo', () => ({ SeoHead: vi.fn() }));

import Page from './+page.svelte';

const returnTo = { origin: 'https://club.example', name: 'Club' };
const data = {
	seo: {},
	confirm: { token: 'tok', returnUrl: '', returnHost: '', email: null, currentEmail: null }
} as never;
const challenge = { success: true, error: null, otp: { tempToken: 'spent' } };

describe('verify page: finished 2FA challenge', () => {
	it('shows the challenge while the action holds an unspent one', () => {
		render(Page, { props: { data, form: challenge as never } });
		expect(document.getElementById('otp-input-0')).not.toBeNull();
	});

	it('drops the spent challenge and shows the continuation link after a custom-domain success', () => {
		render(Page, {
			props: { data, form: { success: true, error: null, returnTo, returnUrl: '' } as never }
		});
		expect(document.getElementById('otp-input-0')).toBeNull();
		expect(
			screen.getByRole('link', { name: m['tenantReturn.continueTo']({ name: 'Club' }) })
		).toHaveAttribute('href', 'https://club.example/login');
	});

	it('keeps the challenge after a throttled attempt', () => {
		render(Page, {
			props: { data, form: { ...challenge, errors: { code: 'Slow down' } } as never }
		});
		expect(document.getElementById('otp-input-0')).not.toBeNull();
	});
});

describe('verify page: confirmation step', () => {
	function confirmData(currentEmail: string | null, email: string | null = 'ann@example.com') {
		return {
			seo: {},
			confirm: { token: 'tok', returnUrl: '/x', returnHost: '', email, currentEmail }
		} as never;
	}

	it('renders the Continue button as a POST to the verify action', () => {
		render(Page, { props: { data: confirmData(null), form: null } });
		const button = screen.getByRole('button', { name: m['authLinks.continueButton']() });
		const form = button.closest('form');
		expect(form).toHaveAttribute('method', 'POST');
		expect(form).toHaveAttribute('action', '?/verify');
		expect(form?.querySelector('input[name="token"]')).toHaveValue('tok');
		expect(
			screen.getByText(m['authLinks.verifyBodyEmail']({ email: 'ann@example.com' }))
		).toBeTruthy();
	});

	it('falls back to the generic body when the address is unknown', () => {
		render(Page, { props: { data: confirmData(null, null), form: null } });
		expect(screen.getByText(m['authLinks.verifyBody']())).toBeTruthy();
	});

	it('shows no signed-in note when nobody is signed in', () => {
		render(Page, { props: { data: confirmData(null), form: null } });
		expect(screen.queryByText(m['authLinks.signedIn']())).toBeNull();
	});

	it('names the signed-in account when its address is known', () => {
		render(Page, { props: { data: confirmData('me@example.com'), form: null } });
		expect(screen.getByText(m['authLinks.signedInAs']({ email: 'me@example.com' }))).toBeTruthy();
	});

	it('shows the generic signed-in note when the address is unknown', () => {
		render(Page, { props: { data: confirmData(''), form: null } });
		expect(screen.getByText(m['authLinks.signedIn']())).toBeTruthy();
	});

	it('shows the error, not the button, after a failed attempt', () => {
		render(Page, {
			props: { data: confirmData(null), form: { success: false, error: 'Nope' } as never }
		});
		expect(screen.queryByRole('button', { name: m['authLinks.continueButton']() })).toBeNull();
		expect(screen.getByText(/Nope/)).toBeTruthy();
	});
});

describe('verify page: session changed between card and click', () => {
	it('posts the confirmed account with the token', () => {
		render(Page, {
			props: {
				data: {
					seo: {},
					confirm: {
						token: 'tok',
						returnUrl: '',
						returnHost: '',
						email: null,
						currentEmail: 'a@b.example',
						expectedUser: 'u1'
					}
				} as never,
				form: null
			}
		});
		const form = screen
			.getByRole('button', { name: m['authLinks.continueButton']() })
			.closest('form');
		expect(form?.querySelector('input[name="expectedUser"]')).toHaveValue('u1');
	});

	it('shows the card of form.confirm, with the account that would really be replaced', () => {
		render(Page, {
			props: {
				data,
				form: {
					confirm: {
						token: 'tok2',
						returnUrl: '/y',
						returnHost: '',
						email: null,
						currentEmail: 'now@b.example',
						expectedUser: 'u2'
					}
				} as never
			}
		});
		expect(screen.getByText(m['authLinks.signedInAs']({ email: 'now@b.example' }))).toBeTruthy();
		const form = screen
			.getByRole('button', { name: m['authLinks.continueButton']() })
			.closest('form');
		expect(form?.querySelector('input[name="token"]')).toHaveValue('tok2');
		expect(form?.querySelector('input[name="expectedUser"]')).toHaveValue('u2');
	});
});
