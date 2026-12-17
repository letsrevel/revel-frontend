import { render, screen, waitFor, within } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { QueryClient } from '@tanstack/svelte-query';
import QueryClientTestWrapper from '$lib/test-utils/QueryClientTestWrapper.svelte';

const claim = vi.hoisted(() => vi.fn());
const toastError = vi.hoisted(() => vi.fn());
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
vi.mock('$app/navigation', () => ({ goto: vi.fn() }));
vi.mock('svelte-sonner', () => ({
	toast: { error: toastError, success: vi.fn(), warning: vi.fn() }
}));
vi.mock('$lib/api/generated/sdk.gen', () => ({ organizationClaimInvitation: claim }));
vi.mock('$lib/stores/auth.svelte', () => ({
	authStore: { isAuthenticated: true, accessToken: 'acc' }
}));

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

function pageProps(t: typeof token): Record<string, unknown> {
	return {
		client,
		component: JoinOrgPage,
		componentProps: { data: { token: t, rejection: null, tokenId: t.id } }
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
