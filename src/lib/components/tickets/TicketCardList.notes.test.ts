import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import TicketCardList from './TicketCardList.svelte';
import TicketTable from './TicketTable.svelte';
import * as m from '$lib/paraglide/messages.js';
import type { AdminTicketSchema } from '$lib/api/generated/types.gen';

/** The buyer's note and a guest's typed pronouns on the organizer's ticket rows. */
function ticket(
	overrides: Partial<AdminTicketSchema> = {},
	user: Partial<AdminTicketSchema['user']> = {}
): AdminTicketSchema {
	return {
		id: 't1',
		user: {
			id: 'u1',
			known: true,
			display_name: 'Alice Anderson',
			email: 'alice@example.com',
			first_name: 'Alice',
			last_name: 'Anderson',
			pronouns: 'she/her',
			...user
		},
		tier: { name: 'General', payment_method: 'free', currency: 'EUR' },
		guest_name: '',
		created_at: '2026-01-01T00:00:00Z',
		status: 'active',
		...overrides
	} as unknown as AdminTicketSchema;
}

const VIEWS = [
	['TicketCardList', TicketCardList],
	['TicketTable', TicketTable]
] as const;

function renderView(view: (typeof VIEWS)[number][1], tickets: AdminTicketSchema[]) {
	const noop = vi.fn();
	return render(view as typeof TicketCardList, {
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
			onUnconfirmPayment: noop
		}
	});
}

const noteLabel = `${m['attendeesAdmin.noteLabel']()}:`;

describe.each(VIEWS)('%s pronouns', (_name, view) => {
	it('prefers the typed pronouns to the profile ones', () => {
		renderView(view, [ticket({ guest_pronouns: 'they/them' })]);
		expect(screen.getByText('(they/them)')).toBeInTheDocument();
		expect(screen.queryByText('(she/her)')).not.toBeInTheDocument();
	});

	it('shows the profile pronouns when none were typed', () => {
		renderView(view, [ticket({ guest_pronouns: '' })]);
		expect(screen.getByText('(she/her)')).toBeInTheDocument();
	});

	it('shows typed pronouns for an unconfirmed guest with a hidden profile', () => {
		renderView(view, [ticket({ guest_pronouns: 'xe/xem' }, { known: false, pronouns: null })]);
		expect(screen.getByText('(xe/xem)')).toBeInTheDocument();
	});

	it('shows the typed pronouns next to another typed name', () => {
		renderView(view, [ticket({ guest_name: 'Gina Guest', guest_pronouns: 'they/them' })]);
		expect(screen.getByText('Gina Guest').parentElement).toHaveTextContent(
			'Gina Guest (they/them)'
		);
		expect(screen.queryByText('(she/her)')).not.toBeInTheDocument();
	});

	it('never shows the profile pronouns for another typed name', () => {
		renderView(view, [ticket({ guest_name: 'Gina Guest', guest_pronouns: null })]);
		expect(screen.getByText('Gina Guest')).toBeInTheDocument();
		expect(screen.queryByText('(she/her)')).not.toBeInTheDocument();
	});

	it('shows no pronouns on a day member row', () => {
		renderView(view, [
			ticket({
				guest_pronouns: 'they/them',
				day_member: { first_name: 'Dana', last_name: 'Day' } as AdminTicketSchema['day_member']
			})
		]);
		expect(screen.queryByText('(they/them)')).not.toBeInTheDocument();
		expect(screen.queryByText('(she/her)')).not.toBeInTheDocument();
	});
});

describe.each(VIEWS)('%s buyer note', (_name, view) => {
	it('shows the note with its label', () => {
		renderView(view, [ticket({ note: 'No stairs, please' })]);
		const block = screen.getByTestId('ticket-note');
		expect(block).toHaveTextContent(`${noteLabel} No stairs, please`);
	});

	it.each([undefined, null, '', '   '])('shows no label and no line for note %j', (note) => {
		renderView(view, [ticket({ note })]);
		expect(screen.queryByTestId('ticket-note')).not.toBeInTheDocument();
		expect(screen.queryByText(noteLabel)).not.toBeInTheDocument();
	});

	it('renders markup in a note and in pronouns as text', () => {
		const { container } = renderView(view, [
			ticket({ note: '<img src=x>', guest_pronouns: '<b>x</b>' })
		]);
		expect(screen.getByText('<img src=x>')).toBeInTheDocument();
		expect(screen.getByText('(<b>x</b>)')).toBeInTheDocument();
		expect(container.querySelector('img, b')).toBeNull();
	});

	it('collapses a long note and expands it', async () => {
		const note = 'n'.repeat(200);
		renderView(view, [ticket({ note })]);
		expect(screen.getByText(`${'n'.repeat(80)}…`)).toBeInTheDocument();
		expect(screen.queryByText(note)).not.toBeInTheDocument();

		const button = screen.getByRole('button', { name: m['attendeesAdmin.noteExpand']() });
		expect(button).toHaveAttribute('aria-expanded', 'false');
		await userEvent.click(button);

		expect(screen.getByText(note)).toBeInTheDocument();
		expect(button).toHaveAttribute('aria-expanded', 'true');
		expect(button).toHaveAccessibleName(m['attendeesAdmin.noteCollapse']());
	});

	// jsdom has no layout: these classes are what make unbroken text wrap.
	it('gives long values without spaces the classes that wrap them', () => {
		const pronouns = 'p'.repeat(100);
		const note = 'n'.repeat(200);
		renderView(view, [ticket({ note, guest_pronouns: pronouns })]);
		expect(screen.getByTestId('ticket-attendee')).toHaveClass('min-w-0', 'break-words');
		expect(screen.getByText(`(${pronouns})`)).toHaveClass('min-w-0');
		expect(screen.getByText(`${'n'.repeat(80)}…`)).toHaveClass('break-words');
	});

	it('lets a long typed name and its pronouns shrink', () => {
		const name = 'g'.repeat(100);
		renderView(view, [ticket({ guest_name: name, guest_pronouns: 'they/them' })]);
		expect(screen.getByText(name)).toHaveClass('min-w-0');
		expect(screen.getByText('(they/them)')).toHaveClass('min-w-0');
	});
});

describe('note position', () => {
	it('uses the full card width, not the narrow block next to the badges', () => {
		renderView(TicketCardList, [ticket({ note: 'No stairs, please' })]);
		expect(screen.getByTestId('ticket-attendee')).not.toContainElement(
			screen.getByTestId('ticket-note')
		);
	});

	it('stays in the attendee cell of the table', () => {
		renderView(TicketTable, [ticket({ note: 'No stairs, please' })]);
		expect(screen.getByTestId('ticket-attendee')).toContainElement(
			screen.getByTestId('ticket-note')
		);
	});
});

describe('TicketTable note width', () => {
	it('caps the attendee block so that a note cannot stretch the table', () => {
		renderView(TicketTable, [ticket({ note: 'n'.repeat(200) })]);
		expect(screen.getByTestId('ticket-attendee')).toHaveClass('max-w-xs');
	});
});
