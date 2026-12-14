import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi } from 'vitest';
import CheckInDialog from './CheckInDialog.svelte';
import { toCheckInTicket } from './checkin-adapter';
import type { AdminTicketDetailSchema, AdminTicketSchema } from '$lib/api/generated/types.gen';

const base = {
	id: 'tkt-1',
	status: 'active',
	user: { first_name: 'Ada', last_name: 'L', email: 'ada@example.com' },
	tier: { name: 'General', payment_method: 'free', price_type: 'fixed' }
};

function renderDialog(ticket: ReturnType<typeof toCheckInTicket>) {
	render(CheckInDialog, {
		props: {
			isOpen: true,
			ticket,
			needsPaymentConfirmation: false,
			onConfirm: vi.fn(),
			onCancel: vi.fn()
		}
	});
}

describe('CheckInDialog staff note before confirming (#1165/#1167)', () => {
	it('shows the note from the single-ticket GET before the person is checked in', () => {
		const detail = { ...base, private_note: 'Needs **step-free** access' };
		renderDialog(toCheckInTicket(detail as unknown as AdminTicketDetailSchema));

		const callout = screen.getByTestId('scan-callout');
		expect(callout).toHaveTextContent('Staff note');
		expect(callout).toHaveTextContent('Needs step-free access');
		// Still unconfirmed: the check-in button is there.
		expect(screen.getByRole('button', { name: /^check in$/i })).toBeInTheDocument();
	});

	it('shows no callout for a list row, which carries no note', () => {
		renderDialog(toCheckInTicket(base as unknown as AdminTicketSchema));
		expect(screen.queryByTestId('scan-callout')).not.toBeInTheDocument();
	});

	it('shows no callout when the server gated the note to null', () => {
		const detail = { ...base, private_note: null };
		renderDialog(toCheckInTicket(detail as unknown as AdminTicketDetailSchema));
		expect(screen.queryByTestId('scan-callout')).not.toBeInTheDocument();
	});
});

describe('CheckInDialog unknown holder (ADR-0020)', () => {
	const masked = {
		id: 'tkt-2',
		status: 'active',
		user: { id: 'u9', known: false, display_name: 'Guest Gina', email: 'gina@example.com' },
		tier: { name: 'General', payment_method: 'free', price_type: 'fixed' }
	};

	it('shows the supplied name, the email and the explanation', () => {
		renderDialog(toCheckInTicket(masked as unknown as AdminTicketSchema));
		expect(screen.getByText('Guest Gina')).toBeInTheDocument();
		expect(screen.getByText('gina@example.com')).toBeInTheDocument();
		expect(screen.getByTestId('unknown-holder-badge')).toBeInTheDocument();
		expect(screen.getByTestId('unknown-holder-explanation')).toBeInTheDocument();
	});

	it('shows no hint for a known holder', () => {
		const known = { ...masked, user: { ...masked.user, known: true } };
		renderDialog(toCheckInTicket(known as unknown as AdminTicketSchema));
		expect(screen.queryByTestId('unknown-holder-badge')).not.toBeInTheDocument();
	});
});

describe('toCheckInTicket', () => {
	it('carries private_note through explicitly', () => {
		const ticket = toCheckInTicket({
			...base,
			private_note: 'VIP'
		} as unknown as AdminTicketDetailSchema);
		expect(ticket.private_note).toBe('VIP');
	});

	it('leaves private_note undefined for list rows', () => {
		expect(toCheckInTicket(base as unknown as AdminTicketSchema).private_note).toBeUndefined();
	});
});

describe('CheckInDialog group total price', () => {
	const pwyc = {
		id: 'tkt-9',
		status: 'active',
		user: { first_name: 'Ada', last_name: 'L', email: 'ada@example.com' },
		tier: {
			name: 'Group',
			payment_method: 'at_the_door',
			price_type: 'pwyc',
			pwyc_min: '5.00',
			currency: 'EUR'
		}
	};

	it('labels the price input as the group total with help text for a group lead', () => {
		renderDialog(
			toCheckInTicket({ ...pwyc, id: 'lead-1', group_id: 'lead-1' } as unknown as AdminTicketSchema)
		);
		const input = screen.getByLabelText('Group total (EUR)');
		expect(input).toHaveAccessibleDescription(/for the whole group/i);
	});

	it('keeps the per-ticket amount label for a single ticket', () => {
		renderDialog(toCheckInTicket({ ...pwyc, group_id: null } as unknown as AdminTicketSchema));
		expect(screen.queryByLabelText('Group total (EUR)')).not.toBeInTheDocument();
		expect(screen.getByLabelText(/amount paid/i)).toBeInTheDocument();
	});
});

describe('CheckInDialog group companion price', () => {
	const companion = {
		id: 'comp-1',
		group_id: 'lead-1',
		status: 'active',
		price_paid: '0.00',
		user: { first_name: 'Ada', last_name: 'L', email: 'ada@example.com' },
		tier: {
			name: 'Group',
			payment_method: 'at_the_door',
			price_type: 'pwyc',
			pwyc_min: '5.00',
			currency: 'EUR'
		}
	};

	function renderCompanion(
		groupRecordedPrice: string | null | undefined,
		overrides: Record<string, unknown> = {}
	) {
		const group_price_paid = groupRecordedPrice;
		const onConfirm = vi.fn();
		render(CheckInDialog, {
			props: {
				isOpen: true,
				ticket: toCheckInTicket({
					...companion,
					group_price_paid,
					...overrides
				} as unknown as AdminTicketSchema),
				needsPaymentConfirmation: overrides.status === 'pending',
				onConfirm,
				onCancel: vi.fn()
			}
		});
		return onConfirm;
	}

	it('is optional when the group price is recorded: help shows it, empty submit sends no price', async () => {
		const onConfirm = renderCompanion('30.00');
		const input = screen.getByLabelText('Group total (EUR)') as HTMLInputElement;
		expect(input.value).toBe('');
		expect(input).toHaveAccessibleDescription(/group's price is recorded: .*30/i);
		const btn = screen.getByRole('button', { name: /confirm payment/i });
		expect(btn).toBeEnabled();
		await userEvent.click(btn);
		expect(onConfirm).toHaveBeenCalledWith(undefined);
	});

	it('shows no numeric placeholder and no suggested range when the price is optional', () => {
		renderCompanion('30.00', {
			tier: { ...companion.tier, pwyc_min: '20.00', pwyc_max: '50.00' }
		});
		const input = screen.getByLabelText('Group total (EUR)') as HTMLInputElement;
		expect(input.placeholder).toBe('');
		expect(screen.queryByText(/suggested/i)).not.toBeInTheDocument();
	});

	it('keeps the placeholder and range hint when the price is required', () => {
		renderCompanion(null, {
			tier: { ...companion.tier, pwyc_min: '20.00', pwyc_max: '50.00' }
		});
		const input = screen.getByLabelText('Group total (EUR)') as HTMLInputElement;
		expect(input.placeholder).toBe('20.00');
		expect(screen.getByText(/suggested/i)).toBeInTheDocument();
	});

	it('is required when no group price is known (null)', () => {
		renderCompanion(null);
		const input = screen.getByLabelText('Group total (EUR)') as HTMLInputElement;
		expect(input.value).toBe('');
		expect(input).toHaveAccessibleDescription(/for the whole group/i);
		expect(screen.getByRole('button', { name: /confirm payment/i })).toBeDisabled();
	});

	it('is required for an active at-the-door companion before any price is recorded', () => {
		renderCompanion(undefined, { status: 'active' });
		expect(screen.getByRole('button', { name: /confirm payment/i })).toBeDisabled();
	});

	it('is required when the recorded price is zero', () => {
		renderCompanion('0.00');
		expect(screen.getByRole('button', { name: /confirm payment/i })).toBeDisabled();
	});

	it('prefills a pending companion with the recorded group price and keeps it required', async () => {
		const onConfirm = renderCompanion('30.00', { status: 'pending' });
		const input = screen.getByLabelText('Group total (EUR)') as HTMLInputElement;
		expect(input.value).toBe('30.00');
		expect(input).toHaveAccessibleDescription(/for the whole group/i);
		await userEvent.clear(input);
		expect(screen.getByRole('button', { name: /confirm payment/i })).toBeDisabled();
		await userEvent.type(input, '25');
		await userEvent.click(screen.getByRole('button', { name: /confirm payment/i }));
		expect(onConfirm).toHaveBeenCalledWith('25');
	});

	it('keeps the total required for a pending companion without a recorded price', () => {
		renderCompanion(null, { status: 'pending' });
		expect(screen.getByRole('button', { name: /confirm payment/i })).toBeDisabled();
	});

	it('shows the group price (never 0.00) on the companion row', () => {
		renderCompanion('30.00');
		const row = screen.getByTestId('checkin-price-row');
		expect(row).toHaveTextContent('Group total (EUR)');
		expect(row).toHaveTextContent(/30/);
		expect(row.textContent).not.toMatch(/(^|\D)0[.,]00/);
	});

	it('falls back to the fixed tier price for a pending fixed-price offline companion', () => {
		renderCompanion(null, {
			status: 'pending',
			tier: {
				name: 'Group',
				payment_method: 'offline',
				price_type: 'fixed',
				price: '40.00',
				currency: 'EUR'
			}
		});
		const row = screen.getByTestId('checkin-price-row');
		expect(row).toHaveTextContent('Group total (EUR)');
		expect(row).toHaveTextContent(/40/);
	});

	it('shows no list price for an online companion without a recorded group price (discounts live on the lead payment)', () => {
		renderCompanion(null, {
			status: 'active',
			tier: {
				name: 'Group',
				payment_method: 'online',
				price_type: 'fixed',
				price: '40.00',
				currency: 'EUR'
			}
		});
		expect(screen.queryByTestId('checkin-price-row')).not.toBeInTheDocument();
	});

	it('shows no list price for a paid offline companion without a recorded group price', () => {
		renderCompanion(null, {
			status: 'active',
			tier: {
				name: 'Group',
				payment_method: 'offline',
				price_type: 'fixed',
				price: '40.00',
				currency: 'EUR'
			}
		});
		expect(screen.queryByTestId('checkin-price-row')).not.toBeInTheDocument();
	});

	it('hides the row for a PWYC companion without a recorded group price', () => {
		renderCompanion(null);
		expect(screen.queryByTestId('checkin-price-row')).not.toBeInTheDocument();
	});

	it('still sends a typed price as the group total', async () => {
		const onConfirm = renderCompanion('30.00');
		await userEvent.type(screen.getByLabelText('Group total (EUR)'), '20');
		await userEvent.click(screen.getByRole('button', { name: /confirm payment/i }));
		expect(onConfirm).toHaveBeenCalledWith('20');
	});

	it('rejects a typed zero', async () => {
		renderCompanion('30.00');
		await userEvent.type(screen.getByLabelText('Group total (EUR)'), '0');
		expect(screen.getByRole('button', { name: /confirm payment/i })).toBeDisabled();
	});
});

describe('CheckInDialog focus management', () => {
	it('moves focus to the price input on open and restores it on close', async () => {
		const opener = document.createElement('button');
		document.body.appendChild(opener);
		opener.focus();
		const ticket = toCheckInTicket({
			id: 'p1',
			status: 'active',
			user: { first_name: 'Ada', last_name: 'L', email: 'a@example.com' },
			tier: {
				name: 'T',
				payment_method: 'at_the_door',
				price_type: 'pwyc',
				pwyc_min: '5.00',
				currency: 'EUR'
			}
		} as unknown as AdminTicketSchema);
		const props = {
			ticket,
			needsPaymentConfirmation: false,
			onConfirm: vi.fn(),
			onCancel: vi.fn()
		};
		const { rerender } = render(CheckInDialog, { props: { ...props, isOpen: true } });
		await vi.waitFor(() =>
			expect(document.getElementById('checkin-pwyc-price-input')).toHaveFocus()
		);
		await rerender({ ...props, isOpen: false });
		await vi.waitFor(() => expect(opener).toHaveFocus());
		opener.remove();
	});

	it('focuses the dialog container when there is no price input', async () => {
		renderDialog(toCheckInTicket(base as unknown as AdminTicketSchema));
		await vi.waitFor(() => expect(screen.getByRole('dialog')).toHaveFocus());
	});
});
