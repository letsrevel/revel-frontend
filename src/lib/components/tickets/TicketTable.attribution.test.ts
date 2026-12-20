import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/svelte';
import * as m from '$lib/paraglide/messages.js';
import userEvent from '@testing-library/user-event';
import TicketTable from './TicketTable.svelte';
import type { AdminTicketSchema } from '$lib/api/generated/types.gen';

/**
 * Attribution line on admin ticket rows (#880 follow-up). Only the two
 * per-row bits this suite cares about are exercised in depth (user + tier);
 * every other field is filled with the minimum the row renderer touches.
 */
function ticket(overrides: Partial<AdminTicketSchema> = {}): AdminTicketSchema {
	return {
		id: 't1',
		user: {
			id: 'u1',
			known: true,
			email: 'alice@example.com',
			first_name: 'Alice',
			last_name: 'Anderson'
		},
		tier: { name: 'General', payment_method: 'free', currency: 'EUR' },
		guest_name: '',
		created_at: '2026-01-01T00:00:00Z',
		status: 'active',
		...overrides
	} as AdminTicketSchema;
}

const noop = vi.fn();

function renderTable(tickets: AdminTicketSchema[]) {
	return render(TicketTable, {
		props: {
			tickets,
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
			onEditNote: noop
		}
	});
}

describe('TicketTable attribution line', () => {
	it('renders "source · campaign" when both are present', () => {
		renderTable([ticket({ attribution: { utm_source: 'instagram', utm_campaign: 'launch' } })]);
		expect(screen.getByText('instagram · launch')).toBeInTheDocument();
	});

	it('falls back to "medium · content" when neither source nor campaign is present', () => {
		renderTable([ticket({ attribution: { utm_medium: 'social', utm_content: 'story' } })]);
		expect(screen.getByText('social · story')).toBeInTheDocument();
	});

	it('renders nothing extra when the ticket has no attribution', () => {
		renderTable([ticket({ attribution: null })]);
		expect(screen.queryByText(/·/)).not.toBeInTheDocument();
	});
});

describe('TicketTable badge wrapping', () => {
	it('wraps and bounds the status badges so the Actions column stays visible', () => {
		renderTable([ticket({ id: 'aaaaaaaa-1', group_size: 2 })]);
		const row = screen.getByTestId('ticket-row-badges');
		expect(row).toHaveClass('flex-wrap');
		expect(row.className).toMatch(/max-w-/);
		expect(row.closest('div.overflow-x-auto')).not.toBeNull();
	});
});

describe('TicketTable group ticket', () => {
	it('shows one row with the group badge and the other names, and no group id or included-price text', () => {
		renderTable([
			ticket({
				id: 'aaaaaaaa-1',
				group_size: 3,
				group_members: [
					{ id: 'm1', guest_name: 'Bea' },
					{ id: 'm2', guest_name: 'Cy' }
				]
			})
		]);
		expect(screen.getAllByTestId('group-ticket-badge')).toHaveLength(1);
		expect(screen.getByTestId('group-ticket-badge')).toHaveTextContent('Group ticket, admits 3');
		expect(screen.getByTestId('group-ticket-members')).toHaveTextContent('With Bea, Cy');
		expect(screen.queryByText(/included in the group price/i)).toBeNull();
		expect(screen.queryByText(/Group ID/i)).toBeNull();
	});

	it('shows no group badge for a single ticket', () => {
		renderTable([ticket({ id: 'aaaaaaaa-1', group_size: null })]);
		expect(screen.queryByTestId('group-ticket-badge')).toBeNull();
	});
});

describe('TicketTable unconfirm action on comps (#1530)', () => {
	const offlineTier = { name: 'Door', payment_method: 'offline', currency: 'EUR' };

	async function openMenu() {
		await userEvent.click(screen.getByRole('button', { name: /more actions/i }));
		// The note action is always in the menu: wait for it so absence checks are meaningful.
		await screen.findByText(m['userNote.editAction']());
	}

	it('offers no "Revert to Pending" for a comp', async () => {
		renderTable([ticket({ tier: offlineTier, sale_source: 'invitation_comp' } as never)]);
		await openMenu();
		expect(screen.queryByText(/revert to pending/i)).not.toBeInTheDocument();
	});

	it('still offers it for an active offline ticket that is not a comp', async () => {
		renderTable([ticket({ tier: offlineTier, sale_source: 'checkout' } as never)]);
		await openMenu();
		expect(await screen.findByText(/revert to pending/i)).toBeInTheDocument();
	});
});
