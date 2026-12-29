import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as m from '$lib/paraglide/messages.js';
import type { AdminTicketSchema } from '$lib/api';
import TicketCardList from './TicketCardList.svelte';
import TicketTable from './TicketTable.svelte';

/** A cancelled ticket of an erased holder: no other action applies to it. */
function ticket(hasAnswers: boolean, status = 'cancelled'): AdminTicketSchema {
	return {
		id: 'ticket-1',
		status,
		guest_name: '',
		created_at: '2026-12-01T10:00:00Z',
		has_checkbox_answers: hasAnswers,
		tier: { id: 't', name: 'Door', payment_method: 'free', price_type: 'fixed' },
		user: { id: 'u1', erased: true, display_name: 'Deleted user', email: null }
	} as unknown as AdminTicketSchema;
}

const noop = vi.fn();
const props = (row: AdminTicketSchema, onShowAnswers: (t: AdminTicketSchema) => void) => ({
	tickets: [row],
	checkInPending: false,
	confirmPaymentPending: false,
	cancelTicketPending: false,
	addMemberPending: false,
	unconfirmPaymentPending: false,
	tiersLoading: false,
	onCheckIn: noop,
	onConfirmPayment: noop,
	onMakeMember: noop,
	onCancelTicket: noop,
	onBlacklist: noop,
	onUnconfirmPayment: noop,
	onShowAnswers
});

const item = () => screen.queryByText(m['checkboxes.answersTitle']());

describe.each([
	['TicketTable', TicketTable],
	['TicketCardList', TicketCardList]
])('%s checkbox answers action', (_name, component) => {
	beforeEach(() => {
		document.body.style.pointerEvents = '';
	});

	it.each(['cancelled', 'checked_in'])(
		'is in the more menu of a %s ticket with answers',
		async (status) => {
			const onShowAnswers = vi.fn();
			const row = ticket(true, status);
			render(component, { props: props(row, onShowAnswers) });
			const user = userEvent.setup();

			await user.click(screen.getByRole('button', { name: /more actions/i }));
			await user.click(await screen.findByText(m['checkboxes.answersTitle']()));

			expect(onShowAnswers).toHaveBeenCalledExactlyOnceWith(row);
		}
	);

	it('is not offered when the ticket has no answers', async () => {
		render(component, { props: props(ticket(false, 'active'), vi.fn()) });

		await userEvent.setup().click(screen.getByRole('button', { name: /more actions/i }));

		// The menu is open; only then does the absence of the item mean something.
		await screen.findByRole('menu', { hidden: true });
		expect(item()).not.toBeInTheDocument();
	});
});
