import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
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
		renderDialog({ id: 'L', group_size: 4, status: 'pending', tier: pwycTier });
		expect(screen.getByLabelText('Total for the group (EUR)')).toBeInTheDocument();
		expect(screen.getByTestId('group-confirm-notice')).toHaveTextContent('4');
	});

	it('shows the notice for a free group too, without an amount input', () => {
		renderDialog({
			id: 'L',
			group_size: 4,
			status: 'pending',
			tier: { ...pwycTier, price_type: 'fixed' }
		});
		expect(screen.getByTestId('group-confirm-notice')).toBeInTheDocument();
		expect(screen.queryByLabelText('Total for the group (EUR)')).not.toBeInTheDocument();
	});

	it('shows no notice and the per-ticket label for a single ticket', () => {
		renderDialog({ id: 'S', group_size: null, status: 'pending', tier: pwycTier });
		expect(screen.queryByTestId('group-confirm-notice')).not.toBeInTheDocument();
		expect(screen.getByLabelText(/amount paid/i)).toBeInTheDocument();
	});
});

describe('ConfirmPaymentDialog complimentary ticket (#1530)', () => {
	it('shows Complimentary and no price input, and confirms without a price', async () => {
		const onConfirm = vi.fn();
		render(ConfirmPaymentDialog, {
			props: {
				isOpen: true,
				ticket: {
					id: 'C',
					status: 'pending',
					sale_source: 'invitation_comp',
					tier: pwycTier
				} as unknown as AdminTicketSchema,
				pwycPricePaid: '',
				isPending: false,
				onConfirm,
				onClose: vi.fn()
			}
		});
		expect(screen.queryByLabelText(/amount paid/i)).not.toBeInTheDocument();
		expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
		expect(screen.getByText('Complimentary')).toBeInTheDocument();
		const button = screen.getByRole('button', { name: /confirm payment/i });
		expect(button).toBeEnabled();
		await userEvent.click(button);
		expect(onConfirm).toHaveBeenCalledTimes(1);
	});
});

describe('ConfirmPaymentDialog complimentary fixed-price ticket (#1530)', () => {
	it('shows Complimentary whatever the tier price type is', () => {
		renderDialog({
			id: 'F',
			status: 'pending',
			sale_source: 'box_office_comp',
			tier: { name: 'GA', payment_method: 'offline', price_type: 'fixed', currency: 'EUR' }
		});
		expect(screen.getByText('Complimentary')).toBeInTheDocument();
	});
});
