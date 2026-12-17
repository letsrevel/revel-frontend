import { render, screen, waitFor, within } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { QueryClient } from '@tanstack/svelte-query';
import QueryClientTestWrapper from '$lib/test-utils/QueryClientTestWrapper.svelte';

const claim = vi.hoisted(() => vi.fn());
const toastError = vi.hoisted(() => vi.fn());
const toastSuccess = vi.hoisted(() => vi.fn());
vi.mock('$lib/api/client', () => ({ client: {} }));
const pageState = vi.hoisted(() => ({ search: '' }));
vi.mock('$app/state', () => ({
	page: {
		data: {},
		get url() {
			return new URL(`http://localhost/join/org/tok%2F1${pageState.search}`);
		}
	}
}));
const gotoMock = vi.hoisted(() => vi.fn());
vi.mock('$app/navigation', () => ({ goto: gotoMock }));
vi.mock('svelte-sonner', () => ({
	toast: { error: toastError, success: toastSuccess, warning: vi.fn() }
}));
vi.mock('$lib/api/generated/sdk.gen', () => ({ organizationClaimInvitation: claim }));
const authState = vi.hoisted(() => ({ isAuthenticated: true, accessToken: 'acc' }));
vi.mock('$lib/stores/auth.svelte', () => ({ authStore: authState }));

import JoinOrgPage from './+page.svelte';

const token = {
	id: 'tok/1',
	organization_name: 'Verein X',
	organization_slug: 'verein-x',
	grants_membership: true,
	grants_staff_status: false,
	expires_at: null,
	uses: 0,
	max_uses: 1
};

const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });

function pageProps(t: typeof token, rejection: unknown = null): Record<string, unknown> {
	return {
		client,
		component: JoinOrgPage,
		componentProps: { data: { token: rejection ? null : t, rejection, tokenId: t.id } }
	};
}

function renderPage(): ReturnType<typeof render> {
	return render(QueryClientTestWrapper, { props: pageProps(token) });
}

describe('join/org page, complete-profile refusal (#1455)', () => {
	beforeEach(() => {
		claim.mockReset();
		toastError.mockReset();
	});

	it('shows the profile step with the fields and a way back, and no error toast', async () => {
		claim.mockResolvedValue({
			response: { ok: false },
			error: {
				allowed: false,
				next_step: 'complete_profile',
				reason_code: 'requires_full_profile',
				missing_profile_fields: ['pronouns']
			}
		});
		renderPage();
		await userEvent.click(screen.getByRole('button', { name: /^claim/i }));

		const step = await screen.findByTestId('membership-profile-step');
		expect(step).toHaveTextContent('Pronouns');
		const link = screen.getByRole('link', { name: 'Complete your profile' });
		const href = link.getAttribute('href') ?? '';
		expect(href).toContain('gate=membership_profile');
		expect(href).toContain(`redirect=${encodeURIComponent('/join/org/tok/1')}`);
		expect(toastError).not.toHaveBeenCalled();
		expect(screen.queryByRole('button', { name: /^claim/i })).not.toBeInTheDocument();
		await waitFor(() => expect(within(step).getByRole('heading')).toHaveFocus());
	});

	it('drops the refusal when another invitation opens on the same page', async () => {
		claim.mockResolvedValue({
			response: { ok: false },
			error: {
				allowed: false,
				next_step: 'complete_profile',
				reason_code: 'requires_full_profile',
				missing_profile_fields: ['pronouns']
			}
		});
		const view = renderPage();
		await userEvent.click(screen.getByRole('button', { name: /^claim/i }));
		await screen.findByTestId('membership-profile-step');

		await view.rerender(
			pageProps({ ...token, id: 'tok/2', organization_name: 'Verein Y', organization_slug: 'y' })
		);
		await waitFor(() => expect(screen.queryByTestId('membership-profile-step')).toBeNull());
		expect(screen.getByRole('button', { name: /^claim/i })).toBeInTheDocument();
	});

	it('a plain 400 still toasts the error and keeps the button', async () => {
		claim.mockResolvedValue({ response: { ok: false }, error: { message: 'Link used up' } });
		renderPage();
		await userEvent.click(screen.getByRole('button', { name: /^claim/i }));

		await waitFor(() => expect(toastError).toHaveBeenCalledWith('Link used up'));
		expect(screen.queryByTestId('membership-profile-step')).not.toBeInTheDocument();
	});
});

describe('join/org page, claim finishing after the page is gone', () => {
	beforeEach(() => {
		claim.mockReset();
		toastError.mockReset();
		toastSuccess.mockReset();
		gotoMock.mockReset();
	});

	it('does not toast or navigate when the page unmounted before the claim succeeded', async () => {
		let finish: (() => void) | undefined;
		claim.mockImplementation(
			() =>
				new Promise((resolveClaim) => {
					finish = () =>
						resolveClaim({
							response: { ok: true },
							data: { name: 'Verein X', slug: 'verein-x' }
						});
				})
		);
		const view = renderPage();
		await userEvent.click(screen.getByRole('button', { name: /^claim/i }));
		view.unmount();
		finish?.();
		await new Promise((r) => setTimeout(r, 20));

		expect(toastSuccess).not.toHaveBeenCalled();
		expect(gotoMock).not.toHaveBeenCalled();
	});

	it('does not toast an error when the page unmounted before the claim failed', async () => {
		let fail: (() => void) | undefined;
		claim.mockImplementation(
			() =>
				new Promise((resolveClaim) => {
					fail = () =>
						resolveClaim({ response: { ok: false }, error: { message: 'Link used up' } });
				})
		);
		const view = renderPage();
		await userEvent.click(screen.getByRole('button', { name: /^claim/i }));
		view.unmount();
		fail?.();
		await new Promise((r) => setTimeout(r, 20));

		expect(toastError).not.toHaveBeenCalled();
	});
});

describe('join/org page, "Not now" link', () => {
	beforeEach(() => {
		pageState.search = '';
	});

	it('links back to a safe returnUrl', () => {
		pageState.search = `?returnUrl=${encodeURIComponent('/events/acme/party?x=1')}`;
		renderPage();
		expect(screen.getByRole('link', { name: 'Not now' })).toHaveAttribute(
			'href',
			'/events/acme/party?x=1'
		);
	});

	it.each(['//evil.example', 'https://evil.example', '/\\evil.example'])(
		'ignores hostile returnUrl %s',
		(raw) => {
			pageState.search = `?returnUrl=${encodeURIComponent(raw)}`;
			renderPage();
			expect(screen.queryByRole('link', { name: 'Not now' })).not.toBeInTheDocument();
		}
	);

	it('is absent without a returnUrl', () => {
		renderPage();
		expect(screen.queryByRole('link', { name: 'Not now' })).not.toBeInTheDocument();
	});
});

describe('join/org page, "Not now" survives every step', () => {
	const back = '/org/acme?ot=x';
	beforeEach(() => {
		claim.mockReset();
		gotoMock.mockReset();
		authState.isAuthenticated = true;
		pageState.search = `?returnUrl=${encodeURIComponent(back)}`;
	});

	it('is offered on the rejection state', () => {
		render(QueryClientTestWrapper, {
			props: pageProps(token, {
				reason: 'expired',
				organization_name: 'Verein X',
				message: 'gone'
			})
		});
		expect(screen.getByRole('link', { name: 'Not now' })).toHaveAttribute('href', back);
	});

	it('stays visible when the profile step replaces the claim button, and rides on its return path', async () => {
		claim.mockResolvedValue({
			response: { ok: false },
			error: {
				allowed: false,
				next_step: 'complete_profile',
				reason_code: 'requires_full_profile',
				missing_profile_fields: ['pronouns']
			}
		});
		renderPage();
		await userEvent.click(screen.getByRole('button', { name: /^claim/i }));
		const step = await screen.findByTestId('membership-profile-step');

		expect(screen.getByRole('link', { name: 'Not now' })).toHaveAttribute('href', back);
		const href =
			within(step).getByRole('link', { name: 'Complete your profile' }).getAttribute('href') ?? '';
		expect(href).toContain(
			`redirect=${encodeURIComponent(`/join/org/tok/1?returnUrl=${encodeURIComponent(back)}`)}`
		);
	});

	it('carries returnUrl through sign-in', async () => {
		authState.isAuthenticated = false;
		renderPage();
		await userEvent.click(screen.getByRole('button', { name: /sign in/i }));
		const target = String(gotoMock.mock.calls[0]?.[0]);
		expect(target).toContain(
			encodeURIComponent(`/join/org/tok/1?returnUrl=${encodeURIComponent(back)}`)
		);
	});
});
