import { render, screen, waitFor, within } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { QueryClient } from '@tanstack/svelte-query';
import QueryClientTestWrapper from '$lib/test-utils/QueryClientTestWrapper.svelte';

const claim = vi.hoisted(() => vi.fn());
const toastError = vi.hoisted(() => vi.fn());
vi.mock('$lib/api/client', () => ({ client: {} }));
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

function renderPage(): void {
	render(QueryClientTestWrapper, {
		props: {
			client: new QueryClient({ defaultOptions: { queries: { retry: false } } }),
			component: JoinOrgPage,
			componentProps: { data: { token, rejection: null, tokenId: 'tok/1' } }
		}
	});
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

	it('a plain 400 still toasts the error and keeps the button', async () => {
		claim.mockResolvedValue({ response: { ok: false }, error: { message: 'Link used up' } });
		renderPage();
		await userEvent.click(screen.getByRole('button', { name: /^claim/i }));

		await waitFor(() => expect(toastError).toHaveBeenCalledWith('Link used up'));
		expect(screen.queryByTestId('membership-profile-step')).not.toBeInTheDocument();
	});
});
