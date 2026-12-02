import { render, screen } from '@testing-library/svelte';
import { describe, it, expect, vi } from 'vitest';
import * as m from '$lib/paraglide/messages.js';

vi.mock('$lib/seo', () => ({ SeoHead: vi.fn() }));

import Page from './+page.svelte';

const returnTo = { origin: 'https://club.example', name: 'Club' };
const data = {
	seo: {},
	success: true,
	error: null,
	otp: { tempToken: 'spent' },
	returnUrl: '',
	returnHost: ''
} as never;

describe('verify page: finished 2FA challenge', () => {
	it('shows the challenge while the load holds an unspent one', () => {
		render(Page, { props: { data, form: null } });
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
			props: { data, form: { success: true, errors: { code: 'Slow down' } } as never }
		});
		expect(document.getElementById('otp-input-0')).not.toBeNull();
	});
});
