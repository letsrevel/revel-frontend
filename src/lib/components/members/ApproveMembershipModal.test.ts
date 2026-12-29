import { render, screen } from '@testing-library/svelte';
import { userEvent } from '@testing-library/user-event';
import { describe, it, expect, vi } from 'vitest';
import ApproveMembershipModal from './ApproveMembershipModal.svelte';
import type { OrganizationMembershipRequestAdminSchema } from '$lib/api/generated/types.gen';

function makeRequest(
	plan: { payment_method: 'offline' | 'online' } | null
): OrganizationMembershipRequestAdminSchema {
	return {
		id: 'req-1',
		status: 'pending',
		created_at: '2026-07-20T10:00:00Z',
		plan,
		similar_blacklist_entries: [],
		user: { id: 'u', email: 'a@example.com', first_name: 'Ada', last_name: 'Lovelace' }
	} as unknown as OrganizationMembershipRequestAdminSchema;
}

function open(plan: { payment_method: 'offline' | 'online' } | null) {
	render(ApproveMembershipModal, {
		props: {
			request: makeRequest(plan),
			tiers: [],
			open: true,
			onClose: vi.fn(),
			onConfirm: vi.fn()
		}
	});
}

describe('ApproveMembershipModal copy per plan type', () => {
	it('explains the awaiting-payment hold for offline plans', async () => {
		open({ payment_method: 'offline' });
		expect(
			await screen.findByText(
				'Approving holds Ada Lovelace as a member awaiting payment and sends them your payment instructions. They become active when you record the first payment.'
			)
		).toBeInTheDocument();
	});

	it('explains checkout for online plans', async () => {
		open({ payment_method: 'online' });
		expect(
			await screen.findByText(
				'Approving lets Ada Lovelace complete checkout. They become a member once the payment goes through.'
			)
		).toBeInTheDocument();
	});

	it('keeps the generic copy when there is no plan', async () => {
		open(null);
		expect(
			await screen.findByText('Select a membership tier to assign to Ada Lovelace.')
		).toBeInTheDocument();
	});
});

describe('ApproveMembershipModal similar blacklist names', () => {
	function openWith(entries: { id: string; name: string }[]) {
		const onConfirm = vi.fn();
		render(ApproveMembershipModal, {
			props: {
				request: { ...makeRequest(null), similar_blacklist_entries: entries },
				// A single tier is selected for the admin, so Approve is ready.
				tiers: [{ id: 'tier-1', name: 'Gold' }] as never,
				open: true,
				onClose: vi.fn(),
				onConfirm
			}
		});
		return onConfirm;
	}

	it('shows the names, not as an alert, and Approve still works', async () => {
		const onConfirm = openWith([
			{ id: 'b1', name: 'Ada Lovelace' },
			{ id: 'b2', name: 'Ada Lovelase' }
		]);
		expect(
			await screen.findByText('Similar names on the blacklist: Ada Lovelace, Ada Lovelase')
		).toBeInTheDocument();
		expect(screen.getByText('You can still approve this request.')).toBeInTheDocument();
		expect(screen.queryByRole('alert')).not.toBeInTheDocument();
		const approve = screen.getByRole('button', { name: 'Approve Request' });
		expect(approve).toBeEnabled();
		await userEvent.click(approve);
		expect(onConfirm).toHaveBeenCalledWith('tier-1');
	});

	it('renders nothing for an empty list', async () => {
		openWith([]);
		await screen.findByRole('dialog');
		expect(screen.queryByTestId('similar-blacklist-names')).not.toBeInTheDocument();
	});
});
