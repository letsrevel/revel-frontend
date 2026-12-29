import { render, screen, waitFor, within } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { QueryClient } from '@tanstack/svelte-query';
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('$lib/api', async (importOriginal) => ({
	...(await importOriginal<typeof import('$lib/api')>()),
	eventadminticketsCheckInTicket: vi.fn()
}));
vi.mock('$app/navigation', () => ({ goto: vi.fn(), invalidateAll: vi.fn() }));

import { eventadminticketsCheckInTicket } from '$lib/api';
import QueryClientTestWrapper from '$lib/test-utils/QueryClientTestWrapper.svelte';
import CheckInDialog from '$lib/components/tickets/CheckInDialog.svelte';
import TicketTable from '$lib/components/tickets/TicketTable.svelte';
import TicketCardList from '$lib/components/tickets/TicketCardList.svelte';
import { DayMemberCheckInError } from '$lib/components/tickets/door-day-member';
import CheckedInNoteDialog from './CheckedInNoteDialog.svelte';
import DayMemberCheckInDialog from './DayMemberCheckInDialog.svelte';
import EventCheckInHarness from './EventCheckInHarness.test.svelte';

const person = {
	state: 'waiting',
	full_name: 'Kim Person',
	informed: true,
	banned: false,
	name_check: false
};
const ticket = {
	id: 't1',
	status: 'active',
	created_at: '2026-12-01T10:00:00Z',
	user: { id: 'u1', first_name: 'Bea', last_name: 'Buyer', email: 'bea@example.com' },
	tier: { name: 'Door', payment_method: 'free', price_type: 'fixed', currency: 'EUR' },
	membership_record: { kind: 'temporary', valid_until: null },
	day_member: person
};
type Code = ConstructorParameters<typeof DayMemberCheckInError>[0]['code'];

function openQuestion(
	code: Code,
	opts: { texts?: string[]; person?: object; props?: Record<string, unknown> } = {}
) {
	const handlers = { onConfirmPerson: vi.fn(), onWithoutMembership: vi.fn(), onCancel: vi.fn() };
	const question = {
		attempt: { code: 't1', preview: { person: { ...person, ...opts.person } } },
		error: new DayMemberCheckInError({
			detail: 'x',
			code,
			full_name: 'Kim Person',
			organization_name: 'Night Club',
			texts: opts.texts
		}),
		successMessage: (name: string) => name
	};
	const view = render(DayMemberCheckInDialog, {
		props: { question, ...handlers, ...opts.props } as never
	});
	return { ...handlers, question, view };
}

describe('DayMemberCheckInDialog', () => {
	it('names the person, tells what the check-in means, and shows the texts on demand', async () => {
		openQuestion('day_member_confirm_person', { texts: ['# House rules'] });
		const dialog = screen.getByRole('dialog', { name: 'Confirm the name: Kim Person' });
		expect(dialog).toHaveTextContent('a day member of Night Club and you accept its rules');
		const heading = screen.getByText('House rules');
		expect(heading).not.toBeVisible();
		await userEvent.click(screen.getByText('Show texts'));
		expect(heading).toBeVisible();
		expect(heading.tagName).toBe('H2');
	});

	it('hides "Show texts" without texts', () => {
		openQuestion('day_member_confirm_person', { texts: [] });
		expect(screen.queryByText('Show texts')).not.toBeInTheDocument();
	});

	it('focuses the safe choice, so Enter on opening does not confirm', async () => {
		const { onConfirmPerson } = openQuestion('day_member_confirm_person');
		await waitFor(() =>
			expect(screen.getByRole('button', { name: 'Do not check in' })).toHaveFocus()
		);
		await userEvent.keyboard('{Enter}');
		expect(onConfirmPerson).not.toHaveBeenCalled();
	});

	it.each([
		['day_member_missing', 'No person is entered for this ticket'],
		['day_member_not_informed', 'The person did not get the email yet']
	] as const)('%s: offers the way without a membership and its note', async (code, title) => {
		const { onWithoutMembership, onConfirmPerson } = openQuestion(code);
		expect(screen.getByRole('dialog', { name: title })).toBeInTheDocument();
		const button = screen.getByRole('button', { name: 'Let in without a membership' });
		expect(button).toHaveAccessibleDescription(/No membership is created/);
		await userEvent.click(button);
		expect(onWithoutMembership).toHaveBeenCalledOnce();
		expect(onConfirmPerson).not.toHaveBeenCalled();
	});

	it('does not say that a banned person becomes a member', () => {
		openQuestion('day_member_confirm_person', { person: { banned: true } });
		expect(screen.getByTestId('door-person-banned')).toHaveTextContent('Kim Person is banned');
		expect(screen.queryByText(/makes you a day member/)).not.toBeInTheDocument();
	});

	it('still says what staff must tell the person when the ban standing is unknown', () => {
		openQuestion('day_member_confirm_person', { person: { banned: undefined } });
		expect(screen.getByText(/makes you a day member/)).toBeInTheDocument();
	});

	it('cannot be closed while the request runs, and announces a failure', async () => {
		const { onCancel, view } = openQuestion('day_member_confirm_person', {
			props: { pending: true }
		});
		await userEvent.keyboard('{Escape}');
		expect(onCancel).not.toHaveBeenCalled();
		await view.rerender({ pending: false, errorMessage: 'Boom' } as never);
		expect(screen.getByRole('alert')).toHaveTextContent('Boom');
		expect(screen.getByRole('button', { name: 'Do not check in' })).toHaveFocus();
	});
});

describe('from the confirm dialog to the question', () => {
	beforeEach(() => vi.mocked(eventadminticketsCheckInTicket).mockReset());

	it('replaces the dialog, moves the focus to the safe choice, then asks about the window', async () => {
		vi.mocked(eventadminticketsCheckInTicket)
			.mockResolvedValueOnce({
				error: { detail: 'x', code: 'day_member_confirm_person', full_name: 'Kim Person' },
				response: { status: 409 }
			} as never)
			.mockResolvedValueOnce({
				error: {
					detail: 'x',
					code: 'check_in_closed',
					opens_at: '2026-12-20T18:00:00Z',
					closes_at: '2026-12-21T02:00:00Z'
				},
				response: { status: 400 }
			} as never);
		render(QueryClientTestWrapper, {
			props: {
				client: new QueryClient(),
				component: EventCheckInHarness,
				componentProps: { ticket }
			}
		});
		const user = userEvent.setup();
		await user.click(screen.getByRole('button', { name: 'Open row' }));
		screen.getByRole('button', { name: /^check in$/i }).focus();
		await user.keyboard('{Enter}');

		const question = await screen.findByRole('dialog', { name: /Confirm the name/ });
		const cancel = within(question).getByRole('button', { name: 'Do not check in' });
		await waitFor(() => expect(cancel).toHaveFocus());
		// Longer than the exit animations: nothing takes the focus back.
		await new Promise((r) => setTimeout(r, 300));
		expect(cancel).toHaveFocus();
		expect(eventadminticketsCheckInTicket).toHaveBeenCalledOnce();

		await user.click(within(question).getByRole('button', { name: /Name confirmed/ }));
		const windowDialog = await screen.findByRole('dialog', { name: 'Check-in has closed' });
		await new Promise((r) => setTimeout(r, 300));
		expect(within(windowDialog).getByRole('button', { name: 'Cancel' })).toHaveFocus();
		expect(screen.queryByRole('dialog', { name: /Confirm the name/ })).not.toBeInTheDocument();
	});
});

describe('CheckInDialog for a ticket of another person', () => {
	const open = (dayMember: object | null, extra: object = {}) =>
		render(CheckInDialog, {
			props: {
				isOpen: true,
				ticket: { ...ticket, ...extra, day_member: dayMember },
				needsPaymentConfirmation: false,
				onConfirm: vi.fn(),
				onCancel: vi.fn(),
				organizationName: 'Night Club'
			} as never
		});

	it('shows the person, the buyer as the buyer, and what the check-in does', () => {
		open(person, { user: { ...ticket.user, known: false } });
		expect(screen.getByText('Kim Person')).toBeInTheDocument();
		expect(screen.getByText('Bea Buyer').parentElement).toHaveTextContent(/purchased by/i);
		expect(screen.queryByText('bea@example.com')).not.toBeInTheDocument();
		expect(screen.queryByTestId('unknown-holder-badge')).not.toBeInTheDocument();
		expect(screen.getByTestId('checkin-makes-member')).toHaveTextContent(
			'This check-in makes Kim Person a day member of Night Club.'
		);
	});

	it('warns before the check-in, with an icon and text', () => {
		open({ ...person, banned: true, name_check: true });
		for (const id of ['door-person-banned', 'door-person-name-check']) {
			const callout = screen.getByTestId(id);
			expect(callout).toHaveTextContent(/ban/);
			expect(callout.querySelector('svg')).not.toBeNull();
		}
		expect(screen.queryByTestId('checkin-makes-member')).not.toBeInTheDocument();
	});

	it('does not promise a membership to a person without the email, as for an unpaid ticket', () => {
		open({ ...person, informed: false });
		expect(screen.queryByTestId('checkin-makes-member')).not.toBeInTheDocument();
		expect(screen.getByTestId('checkin-person-not-informed')).toHaveTextContent(
			'The person did not get the email yet'
		);
		expect(screen.getByRole('button', { name: /^check in$/i })).toBeEnabled();
	});

	it('does not promise a membership when the ban standing is unknown', () => {
		open({ state: 'waiting', full_name: 'Kim Person' });
		expect(screen.queryByTestId('checkin-makes-member')).not.toBeInTheDocument();
		expect(screen.getByTestId('checkin-person-unknown')).toHaveTextContent(
			'You can still check this person in.'
		);
	});

	it('says that an expired ticket creates no membership, and never uses the buyer as the person', () => {
		open({ ...person, state: 'expired', full_name: null });
		expect(screen.getByTestId('checkin-person-expired')).toHaveTextContent(
			'A check-in now creates no membership.'
		);
		expect(screen.getByText('Unknown User')).toBeInTheDocument();
	});

	it('is unchanged without day_member', () => {
		open(null);
		expect(screen.getByText('bea@example.com')).toBeInTheDocument();
		expect(screen.queryByText(/purchased by/i)).not.toBeInTheDocument();
		expect(screen.queryByTestId('checkin-makes-member')).not.toBeInTheDocument();
	});
});

it('shows the similar-name warning in the note dialog', () => {
	render(CheckedInNoteDialog, {
		props: {
			note: {
				name: 'Kim',
				body: 'Hi',
				membership: null,
				bannedWarning: null,
				nameCheckWarning: 'Similar name'
			},
			onClose: vi.fn()
		}
	});
	expect(screen.getByText('Similar name')).toBeInTheDocument();
});

describe.each([
	['TicketTable', TicketTable],
	['TicketCardList', TicketCardList]
])('%s row for another person', (_name, component) => {
	const list = (dayMember: object | null) => {
		const noop = vi.fn();
		render(component, {
			props: {
				tickets: [
					{
						...ticket,
						user: { ...ticket.user, profile_picture_url: '/bea.jpg' },
						day_member: dayMember
					}
				],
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
			} as never
		});
	};

	it('shows the person and the buyer, without the badge or picture of the buyer', () => {
		list({ state: 'waiting', full_name: 'Kim Person' });
		expect(screen.getByText('This ticket is for Kim Person.')).toBeInTheDocument();
		expect(screen.getByText(/purchased by bea buyer/i)).toBeInTheDocument();
		expect(screen.queryByTestId('day-member-badge')).not.toBeInTheDocument();
		expect(document.querySelector('img')).toBeNull();
		expect(screen.getByRole('img')).toHaveAccessibleName("Kim Person's avatar");
	});

	it('says that nobody is entered when the person is missing', () => {
		list({ state: 'missing', full_name: null });
		expect(screen.getByText('No person is entered for this ticket')).toBeInTheDocument();
	});

	it('is unchanged without day_member', () => {
		list(null);
		expect(screen.getByText('Bea Buyer')).toBeInTheDocument();
		expect(screen.getByTestId('day-member-badge')).toBeInTheDocument();
		expect(screen.queryByText(/purchased by/i)).not.toBeInTheDocument();
	});
});
