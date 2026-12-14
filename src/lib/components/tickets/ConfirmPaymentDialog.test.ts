import { render, screen } from '@testing-library/svelte';
import { describe, it, expect, vi } from 'vitest';
import ConfirmPaymentDialog from './ConfirmPaymentDialog.svelte';
import type { AdminTicketSchema } from '$lib/api/generated/types.gen';

const pwycTier = {
	name: 'Group',
	payment_method: 'offline',
	price_type: 'pwyc',
	pwyc_min: '5.00',
	currency: 'EUR',
	people_per_ticket: 4
};

function renderDialog(ticket: Record<string, unknown>) {
	render(ConfirmPaymentDialog, {
		props: {
			isOpen: true,
			ticket: ticket as unknown as AdminTicketSchema,
			pwycPricePaid: '',
			isPending: false,
			onConfirm: vi.fn(),
			onClose: vi.fn()
		}
	});
}

describe('ConfirmPaymentDialog group ticket', () => {
	it('labels the amount as the group total and shows the whole-group notice', () => {
		renderDialog({ id: 'L', group_id: 'L', status: 'pending', tier: pwycTier });
		expect(screen.getByLabelText('Group total (EUR)')).toBeInTheDocument();
		expect(screen.getByTestId('group-confirm-notice')).toHaveTextContent(
			'confirms all 4 tickets of the group'
		);
	});

	it('shows the notice for a free group too, without an amount input', () => {
		renderDialog({
			id: 'L',
			group_id: 'L',
			status: 'pending',
			tier: { ...pwycTier, price_type: 'fixed' }
		});
		expect(screen.getByTestId('group-confirm-notice')).toBeInTheDocument();
		expect(screen.queryByLabelText('Group total (EUR)')).not.toBeInTheDocument();
	});

	it('shows no notice and the per-ticket label for a single ticket', () => {
		renderDialog({ id: 'S', group_id: null, status: 'pending', tier: pwycTier });
		expect(screen.queryByTestId('group-confirm-notice')).not.toBeInTheDocument();
		expect(screen.getByLabelText(/amount paid/i)).toBeInTheDocument();
	});
});
