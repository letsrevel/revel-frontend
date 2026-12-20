import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi } from 'vitest';
import CheckInDialog from './CheckInDialog.svelte';
import { toCheckInTicket } from './checkin-adapter';
import { CheckInWindowError } from './check-in-window';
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

describe('CheckInDialog group ticket (#1770)', () => {
	const group = {
		id: 'grp-1',
		status: 'active',
		group_size: 3,
		group_members: [
			{ id: 'm1', guest_name: 'Bo Chen' },
			{ id: 'm2', guest_name: 'Cy Diaz' }
		],
		user: { first_name: 'Ada', last_name: 'L', email: 'ada@example.com' },
		tier: {
			name: 'Group',
			payment_method: 'at_the_door',
			price_type: 'pwyc',
			pwyc_min: '5.00',
			currency: 'EUR'
		}
	};

	function renderGroup(overrides: Record<string, unknown> = {}) {
		const onConfirm = vi.fn();
		render(CheckInDialog, {
			props: {
				isOpen: true,
				ticket: toCheckInTicket({ ...group, ...overrides } as unknown as AdminTicketSchema),
				needsPaymentConfirmation: overrides.status === 'pending',
				onConfirm,
				onCancel: vi.fn()
			}
		});
		return onConfirm;
	}

	it('shows the group badge, the member names and that everyone is checked in', () => {
		renderGroup();
		expect(screen.getByTestId('group-ticket-badge')).toHaveTextContent(/3/);
		expect(screen.getByTestId('group-ticket-members')).toHaveTextContent('Bo Chen, Cy Diaz');
		expect(screen.getByText('Checks in all 3 people')).toBeInTheDocument();
	});

	it('labels the price input as the group total with help text', () => {
		renderGroup();
		const input = screen.getByLabelText('Total for the group (EUR)');
		expect(input).toHaveAccessibleDescription(/price for the whole group/i);
	});

	it('prefills pwyc_min as the group total, requires a total, and sends the typed one', async () => {
		const onConfirm = renderGroup();
		const input = screen.getByLabelText('Total for the group (EUR)') as HTMLInputElement;
		expect(input.value).toBe('5.00');
		const btn = screen.getByRole('button', { name: /confirm payment/i });
		await userEvent.clear(input);
		expect(btn).toBeDisabled();
		await userEvent.type(input, '45');
		expect(btn).toBeEnabled();
		await userEvent.click(btn);
		expect(onConfirm).toHaveBeenCalledWith('45');
	});

	it('rejects a typed zero', async () => {
		renderGroup();
		const input = screen.getByLabelText('Total for the group (EUR)');
		await userEvent.clear(input);
		await userEvent.type(input, '0');
		expect(screen.getByRole('button', { name: /confirm payment/i })).toBeDisabled();
	});

	it('says the whole group was already checked in for a checked-in group ticket', () => {
		renderGroup({ status: 'checked_in' });
		expect(
			screen.getByText('This group ticket was already checked in (3 people).')
		).toBeInTheDocument();
	});

	it.each(['checked_in', 'cancelled'])(
		'keeps the badge but drops "Checks in all" for a %s group ticket',
		(status) => {
			renderGroup({ status });
			expect(screen.getByTestId('group-ticket-badge')).toBeInTheDocument();
			expect(screen.queryByText(/checks in all/i)).not.toBeInTheDocument();
		}
	);

	it('keeps the single-ticket already-checked-in text for a single ticket', () => {
		renderGroup({ status: 'checked_in', group_size: null, group_members: [] });
		expect(screen.queryByText(/group ticket was already/i)).not.toBeInTheDocument();
	});

	it('shows no group parts for a single ticket and keeps the per-ticket label', () => {
		renderGroup({ group_size: null, group_members: [] });
		expect(screen.queryByTestId('group-ticket-badge')).not.toBeInTheDocument();
		expect(screen.queryByText(/checks in all/i)).not.toBeInTheDocument();
		expect(screen.queryByLabelText('Total for the group (EUR)')).not.toBeInTheDocument();
		expect(screen.getByLabelText(/amount paid/i)).toBeInTheDocument();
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

describe('CheckInDialog check-in window warning (#1526)', () => {
	const warn = (code: 'check_in_not_open' | 'check_in_closed') =>
		new CheckInWindowError({
			detail: 'x',
			code,
			opens_at: '2026-12-20T18:00:00Z',
			closes_at: '2026-12-21T02:00:00Z'
		});

	function renderWarned(code: 'check_in_not_open' | 'check_in_closed') {
		const onForce = vi.fn();
		const onConfirm = vi.fn();
		render(CheckInDialog, {
			props: {
				isOpen: true,
				ticket: toCheckInTicket(base as unknown as AdminTicketSchema),
				needsPaymentConfirmation: false,
				onConfirm,
				onCancel: vi.fn(),
				windowWarning: warn(code),
				onForce
			}
		});
		return { onForce, onConfirm };
	}

	it('shows an alert whose title follows the code', () => {
		renderWarned('check_in_not_open');
		const alert = screen.getByTestId('checkin-window-warning');
		expect(alert).toHaveAttribute('role', 'alert');
		expect(alert).toHaveTextContent('Check-in is not open yet');
		expect(alert).toHaveTextContent(/Check-in opens .* and closes /);
	});

	it('says closed for check_in_closed', () => {
		renderWarned('check_in_closed');
		expect(screen.getByTestId('checkin-window-warning')).toHaveTextContent('Check-in has closed');
	});

	it('replaces the primary button with "Check in anyway", which forces', async () => {
		const { onForce, onConfirm } = renderWarned('check_in_closed');
		expect(screen.queryByRole('button', { name: /^check in$/i })).not.toBeInTheDocument();
		await userEvent.click(screen.getByRole('button', { name: 'Check in anyway' }));
		expect(onForce).toHaveBeenCalledWith(undefined);
		expect(onConfirm).not.toHaveBeenCalled();
	});

	it('moves focus to Cancel', async () => {
		renderWarned('check_in_closed');
		await vi.waitFor(() => expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus());
	});

	it('waits for Cancel to be enabled before focusing it', async () => {
		const props = {
			isOpen: true,
			ticket: toCheckInTicket(base as unknown as AdminTicketSchema),
			needsPaymentConfirmation: false,
			onConfirm: vi.fn(),
			onCancel: vi.fn(),
			windowWarning: warn('check_in_closed'),
			onForce: vi.fn()
		};
		const focused: HTMLElement[] = [];
		const focusSpy = vi.spyOn(HTMLElement.prototype, 'focus').mockImplementation(function (
			this: HTMLElement
		) {
			focused.push(this);
		});
		const { rerender } = render(CheckInDialog, { props: { ...props, isLoading: true } });
		const cancel = screen.getByRole('button', { name: 'Cancel' });
		expect(cancel).toBeDisabled();
		// A focus() on a disabled button is a silent no-op, so it must not be tried yet.
		await new Promise((r) => setTimeout(r, 20));
		expect(focused).not.toContain(cancel);
		await rerender({ ...props, isLoading: false });
		await vi.waitFor(() => expect(focused).toContain(cancel));
		focusSpy.mockRestore();
	});

	it('shows no warning and the normal button without a window refusal', () => {
		renderDialog(toCheckInTicket(base as unknown as AdminTicketSchema));
		expect(screen.queryByTestId('checkin-window-warning')).not.toBeInTheDocument();
		expect(screen.getByRole('button', { name: /^check in$/i })).toBeInTheDocument();
	});
});

describe('CheckInDialog complimentary ticket (#1530)', () => {
	it('shows Complimentary, no price input, and checks in without a price', async () => {
		const onConfirm = vi.fn();
		const comp = {
			...base,
			status: 'pending',
			sale_source: 'invitation_comp',
			tier: { name: 'Door', payment_method: 'at_the_door', price_type: 'pwyc', pwyc_min: '5.00' }
		};
		render(CheckInDialog, {
			props: {
				isOpen: true,
				ticket: toCheckInTicket(comp as unknown as AdminTicketSchema),
				needsPaymentConfirmation: true,
				onConfirm,
				onCancel: vi.fn()
			}
		});
		expect(document.getElementById('checkin-pwyc-price-input')).toBeNull();
		expect(screen.getAllByText('Complimentary').length).toBeGreaterThan(0);
		const button = screen.getByRole('button', { name: /confirm payment/i });
		expect(button).toBeEnabled();
		await userEvent.click(button);
		expect(onConfirm).toHaveBeenCalledWith(undefined);
	});
});
