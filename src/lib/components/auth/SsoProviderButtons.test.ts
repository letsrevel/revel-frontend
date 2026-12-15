import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/svelte';
import SsoProviderButtons from './SsoProviderButtons.svelte';
import { API_BASE_URL } from '$lib/config/api';

const { pageData, pageUrl } = vi.hoisted(() => ({
	pageData: { tenant: null as unknown },
	pageUrl: { current: new URL('https://app.example.com/login') }
}));

vi.mock('$app/state', () => ({
	page: {
		get data() {
			return pageData;
		},
		get url() {
			return pageUrl.current;
		}
	}
}));

beforeEach(() => {
	pageData.tenant = null;
	pageUrl.current = new URL('https://app.example.com/login');
});

const providers = [
	{ key: 'google', name: 'Google' },
	{ key: 'keycloak', name: 'Keycloak (e2e)' }
];

describe('SsoProviderButtons', () => {
	it('renders one start link per provider carrying the return URL', () => {
		render(SsoProviderButtons, { props: { providers, returnUrl: '/events' } });

		const google = screen.getByRole('link', { name: 'Continue with Google' });
		expect(google.getAttribute('href')).toContain('/api/auth/oidc/google/start');
		expect(google.getAttribute('href')).toContain(`return_url=${encodeURIComponent('/events')}`);
		expect(screen.getByRole('link', { name: 'Continue with Keycloak (e2e)' })).toBeTruthy();
	});

	it('omits return_url when none is given', () => {
		render(SsoProviderButtons, { props: { providers } });
		expect(
			screen.getByRole('link', { name: 'Continue with Google' }).getAttribute('href')
		).not.toContain('return_url');
	});

	it('renders nothing when there are no providers', () => {
		render(SsoProviderButtons, { props: { providers: [] } });
		expect(screen.queryByRole('link')).toBeNull();
	});

	it('shows official brand marks for known providers only, without changing link names', () => {
		render(SsoProviderButtons, {
			props: {
				providers: [...providers, { key: 'github', name: 'GitHub' }]
			}
		});

		// icons are decorative: accessible names stay "Continue with X"
		const google = screen.getByRole('link', { name: 'Continue with Google' });
		const github = screen.getByRole('link', { name: 'Continue with GitHub' });
		const keycloak = screen.getByRole('link', { name: 'Continue with Keycloak (e2e)' });

		expect(google.querySelector('[data-testid="sso-icon-google"]')).toBeTruthy();
		expect(github.querySelector('[data-testid="sso-icon-github"]')).toBeTruthy();
		expect(keycloak.querySelector('svg')).toBeNull();
	});

	it('shows the provider buttons on a tenant host', () => {
		pageData.tenant = { id: 'org-1' };
		pageUrl.current = new URL('https://acme.example.org/login');
		render(SsoProviderButtons, { props: { providers } });
		expect(screen.getByRole('link', { name: 'Continue with Google' })).toBeTruthy();
		expect(screen.getByRole('link', { name: 'Continue with Keycloak (e2e)' })).toBeTruthy();
	});

	it('names the current host with return_host on a tenant host', () => {
		pageData.tenant = { id: 'org-1' };
		pageUrl.current = new URL('https://acme.example.org/login');
		render(SsoProviderButtons, { props: { providers } });
		const google = screen.getByRole('link', { name: 'Continue with Google' });
		expect(google.getAttribute('href')).toBe(
			`${API_BASE_URL}/api/auth/oidc/google/start?return_host=acme.example.org`
		);
	});

	it('keeps return_url first and adds return_host on a tenant host with a return URL', () => {
		pageData.tenant = { id: 'org-1' };
		pageUrl.current = new URL('https://acme.example.org/login');
		render(SsoProviderButtons, { props: { providers, returnUrl: '/events' } });
		const google = screen.getByRole('link', { name: 'Continue with Google' });
		expect(google.getAttribute('href')).toBe(
			`${API_BASE_URL}/api/auth/oidc/google/start?return_url=${encodeURIComponent('/events')}&return_host=acme.example.org`
		);
	});

	it('adds no return_host on the platform host and keeps the previous start URL', () => {
		render(SsoProviderButtons, { props: { providers, returnUrl: '/events' } });
		const google = screen.getByRole('link', { name: 'Continue with Google' });
		expect(google.getAttribute('href')).toBe(
			`${API_BASE_URL}/api/auth/oidc/google/start?return_url=${encodeURIComponent('/events')}`
		);
		expect(google.getAttribute('href')).not.toContain('return_host');
	});
});
