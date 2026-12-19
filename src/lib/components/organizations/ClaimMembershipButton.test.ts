import { render, screen, waitFor, within } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { OrganizationTokenPreviewSchema } from '$lib/api/generated/types.gen';

const claim = vi.hoisted(() => vi.fn());
const toastError = vi.hoisted(() => vi.fn());
vi.mock('$lib/api/client', () => ({ client: {} }));
vi.mock('$app/navigation', () => ({ goto: vi.fn() }));
vi.mock('svelte-sonner', () => ({ toast: { error: toastError, success: vi.fn() } }));
vi.mock('$lib/api/generated/sdk.gen', () => ({ organizationClaimInvitation: claim }));
vi.mock('$lib/stores/auth.svelte', () => ({ authStore: { accessToken: 'acc' } }));

import ClaimMembershipButton from './ClaimMembershipButton.svelte';

const details = {
	organization_name: 'Verein X',
	grants_membership: true
} as OrganizationTokenPreviewSchema;

describe('ClaimMembershipButton, complete-profile refusal (#1455)', () => {
	beforeEach(() => {
		claim.mockReset();
		toastError.mockReset();
	});

	it('swaps the button for the profile step, with a link back to this page and no toast', async () => {
		claim.mockResolvedValue({
			response: { ok: false },
			error: {
				allowed: false,
				next_step: 'complete_profile',
				reason_code: 'requires_full_profile',
				missing_profile_fields: ['name']
			}
		});
		render(ClaimMembershipButton, { props: { tokenId: 't1', tokenDetails: details } });
		await userEvent.click(screen.getByRole('button'));

		const step = await screen.findByTestId('membership-profile-step');
		expect(step).toHaveTextContent('Verein X');
		const href = screen.getByRole('link', { name: 'Complete your profile' }).getAttribute('href');
		expect(href).toContain('gate=membership_profile');
		expect(href).toContain(`redirect=${encodeURIComponent(window.location.pathname)}`);
		expect(toastError).not.toHaveBeenCalled();
		expect(screen.queryByRole('button')).not.toBeInTheDocument();
		await waitFor(() => expect(within(step).getByRole('heading')).toHaveFocus());
	});

	it('a plain 400 still toasts the backend message', async () => {
		claim.mockResolvedValue({ response: { ok: false }, error: { message: 'Link used up' } });
		render(ClaimMembershipButton, { props: { tokenId: 't1', tokenDetails: details } });
		await userEvent.click(screen.getByRole('button'));

		await waitFor(() => expect(toastError).toHaveBeenCalledWith('Link used up'));
		expect(screen.queryByTestId('membership-profile-step')).not.toBeInTheDocument();
	});
});
