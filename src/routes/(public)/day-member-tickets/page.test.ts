import { render, screen, within } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import * as m from '$lib/paraglide/messages.js';
import { invalidateAll } from '$app/navigation';
import type { DayMember } from '$lib/day-member/person';
import type { DayMemberTicketsResult } from '$lib/server/day-member-tickets';
import { formatDateTime } from '$lib/utils/date';
import Page from './+page.svelte';
import type { SaveState } from './+page.server';

vi.mock('$app/navigation', () => ({ invalidateAll: vi.fn(() => Promise.resolve()) }));

const member: DayMember = {
	state: 'waiting',
	fullName: 'Grace Hopper',
	email: 'grace@example.com',
	emailStatus: null,
	canChange: true,
	changesLeft: 2
};

function ok(...members: (DayMember | null)[]): DayMemberTicketsResult {
	return {
		status: 'ok',
		view: {
			eventName: 'Ball',
			eventStart: '2027-01-02T20:00:00Z',
			eventTimezone: 'Europe/Vienna',
			organizationName: 'Verein X',
			organizationSlug: 'verein-x',
			tickets: members.map((dayMember, i) => ({
				ticketId: `t${i}`,
				tierName: `Tier ${i}`,
				dayMember
			}))
		}
	};
}

function renderPage(result: DayMemberTicketsResult, save?: SaveState) {
	const data = { token: 'a b&c', result };
	const view = render(Page, {
		props: { data, form: save ? { save } : undefined } as never
	});
	return { ...view, data };
}

const cards = () => screen.getAllByTestId('day-member-ticket');
const nameFields = () => screen.queryAllByLabelText(m['dayMember.personName']());
const values = { fullName: 'Typed Name', email: 'typed@example.com' };

beforeEach(() => vi.stubGlobal('fetch', vi.fn()));

describe('day-member-tickets page', () => {
	it('shows the event, the date in its timezone, and stays out of search engines', () => {
		renderPage(ok(member));
		expect(
			screen.getByText(
				m['dayMember.buyerPageSubtitle']({ event: 'Ball', organization: 'Verein X' })
			)
		).toBeInTheDocument();
		expect(
			screen.getByText(formatDateTime('2027-01-02T20:00:00Z', 'Europe/Vienna'))
		).toBeInTheDocument();
		expect(document.head.querySelector('meta[name="robots"]')).toHaveAttribute(
			'content',
			'noindex,nofollow'
		);
		expect(document.head.querySelector('meta[name="referrer"]')).toHaveAttribute(
			'content',
			'strict-origin'
		);
		expect(fetch).not.toHaveBeenCalled();
	});

	it('waiting: a closed "Change person" with the current values; the action keeps the token', async () => {
		const { container } = renderPage(ok(member));
		const details = container.querySelector('details') as HTMLDetailsElement;
		expect(details.open).toBe(false);
		await userEvent.click(screen.getByText(m['dayMember.changePerson']()));
		expect(details.open).toBe(true);
		expect(nameFields()[0]).toHaveValue('Grace Hopper');
		expect(container.querySelector('form')).toHaveAttribute('action', '?token=a%20b%26c');
		expect(container.querySelector('input[name="ticket_id"]')).toHaveValue('t0');
	});

	it('an unchanged person: sends nothing and says so', async () => {
		renderPage(ok(member));
		await userEvent.click(screen.getByText(m['dayMember.changePerson']()));
		await userEvent.click(screen.getByRole('button', { name: m['dayMember.savePerson']() }));
		expect(screen.getByText(m['dayMember.unchangedPerson']())).toBeInTheDocument();
		expect(fetch).not.toHaveBeenCalled();
	});

	it('announces the unchanged answer of the action', () => {
		renderPage(ok(member), { outcome: 'unchanged', ticketId: 't0', values });
		expect(screen.getByText(m['dayMember.unchangedPerson']())).toHaveAttribute('role', 'status');
		expect(screen.queryByText(m['dayMember.savedPerson']())).not.toBeInTheDocument();
	});

	it.each([
		['queued', () => m['dayMember.emailQueued']()],
		['sent', () => m['dayMember.emailSent']()],
		['not_sent', () => m['dayMember.emailNotSent']()]
	])('email status %s', (emailStatus, text) => {
		renderPage(ok({ ...member, emailStatus }));
		const line = screen.getByText(text());
		expect(!!line.querySelector('svg')).toBe(emailStatus === 'not_sent');
		expect(screen.getByText(m['dayMember.changePerson']())).toBeInTheDocument();
	});

	it.each([null, 'bounced'])('email status %s shows nothing', (emailStatus) => {
		renderPage(ok({ ...member, emailStatus }));
		for (const text of [
			m['dayMember.emailQueued'](),
			m['dayMember.emailSent'](),
			m['dayMember.emailNotSent']()
		]) {
			expect(screen.queryByText(text)).not.toBeInTheDocument();
		}
	});

	it('cancel closes the form and drops the typed values', async () => {
		const { container } = renderPage(ok(member));
		await userEvent.click(screen.getByText(m['dayMember.changePerson']()));
		await userEvent.type(nameFields()[0], ' X');
		await userEvent.click(screen.getByRole('button', { name: m['dayMember.cancelChange']() }));
		expect(container.querySelector('details')?.open).toBe(false);
		expect(nameFields()[0]).toHaveValue('Grace Hopper');
	});

	it('needs_person: the attention text and an open, empty form without Cancel', () => {
		const { container } = renderPage(
			ok({ ...member, state: 'needs_person', fullName: null, email: null })
		);
		expect(screen.getByText(m['dayMember.needsPersonBody']())).toBeInTheDocument();
		expect(nameFields()[0]).toHaveValue('');
		expect(container.querySelector('details')).toBeNull();
		expect(
			screen.queryByRole('button', { name: m['dayMember.cancelChange']() })
		).not.toBeInTheDocument();
	});

	it.each(['waiting', 'needs_person'])('%s with no changes left: no form', (state) => {
		renderPage(ok({ ...member, state, canChange: false, changesLeft: 0 }));
		expect(screen.getByText(m['dayMember.noChangesLeft']())).toBeInTheDocument();
		expect(nameFields()).toHaveLength(0);
	});

	it.each(['checked_in', 'cancelled'])('%s is read only', (state) => {
		renderPage(ok({ ...member, state }));
		expect(screen.getByText('grace@example.com')).toBeInTheDocument();
		expect(nameFields()).toHaveLength(0);
		expect(screen.queryByText(m['dayMember.noChangesLeft']())).not.toBeInTheDocument();
	});

	it('shows a refusal at the fields of its own ticket only, with the typed values', () => {
		renderPage(ok(member, member), {
			outcome: 'invalid',
			errors: { email: 'duplicate' },
			ticketId: 't1',
			values
		});
		const [first, second] = cards();
		const email = within(second).getByLabelText(m['dayMember.personEmail']());
		expect(email).toHaveValue('typed@example.com');
		expect(email).toHaveAccessibleDescription(m['dayMember.errorDuplicate']());
		expect(second.querySelector('details')?.open).toBe(true);
		expect(first.querySelector('[aria-invalid]')).toBeNull();
		expect(first.querySelector('details')?.open).toBe(false);
	});

	it.each([
		['not_found', () => m['dayMember.buyerInvalidBody']()],
		['throttled', () => m['dayMember.throttledBody']()],
		['error', () => m['dayMember.errorSave']()]
	] as const)('announces %s at the ticket and keeps the values', (outcome, text) => {
		renderPage(ok(member), { outcome, ticketId: 't0', values });
		expect(screen.getByText(text())).toHaveAttribute('role', 'alert');
		expect(nameFields()[0]).toHaveValue('Typed Name');
	});

	it('success: announces it, shows the new person and keeps it after another save', async () => {
		const { rerender, data } = renderPage(ok(member, member));
		const saved = (ticketId: string, fullName: string) => ({
			save: { outcome: 'saved', dayMember: { ...member, fullName }, ticketId, values }
		});
		await rerender({ data, form: saved('t0', 'New One') } as never);
		expect(within(cards()[0]).getByText(m['dayMember.savedPerson']())).toHaveAttribute(
			'role',
			'status'
		);
		await rerender({ data, form: saved('t1', 'New Two') } as never);

		const [first, second] = cards();
		expect(first).toHaveTextContent(m['dayMember.ticketFor']({ name: 'New One' }));
		expect(second).toHaveTextContent(m['dayMember.ticketFor']({ name: 'New Two' }));
		await vi.waitFor(() =>
			expect(within(second).getByRole('heading', { name: 'Tier 1' })).toHaveFocus()
		);
	});

	const conflict: SaveState = {
		outcome: 'conflict',
		detail: 'This person has checked in.',
		ticketId: 't0',
		values
	};

	it('conflict without JavaScript: the text at its ticket, the form closed and reset', () => {
		renderPage(ok(member, member), conflict);
		const [first, second] = cards();
		expect(within(first).getByText(conflict.detail)).toHaveAttribute('role', 'alert');
		expect(within(second).queryByText(conflict.detail)).not.toBeInTheDocument();
		expect(first.querySelector('details')?.open).toBe(false);
		expect(nameFields()[0]).toHaveValue('Grace Hopper');
	});

	it('conflict: reads the tickets again and keeps the text when the state has changed', async () => {
		const { rerender, data } = renderPage(ok(member));
		vi.mocked(invalidateAll).mockClear();
		await rerender({ data, form: { save: conflict } } as never);
		await vi.waitFor(() => expect(invalidateAll).toHaveBeenCalledOnce());
		await vi.waitFor(() => expect(screen.getByRole('heading', { name: 'Tier 0' })).toHaveFocus());

		const fresh = ok({ ...member, state: 'checked_in', canChange: false });
		await rerender({ data: { ...data, result: fresh }, form: { save: conflict } } as never);
		expect(screen.getByText(conflict.detail)).toHaveAttribute('role', 'alert');
		expect(nameFields()).toHaveLength(0);
	});

	it('conflict: the fresh ticket wins over an earlier saved person', async () => {
		const { rerender, data } = renderPage(ok(member));
		const saved = {
			outcome: 'saved',
			dayMember: { ...member, fullName: 'Old Save' },
			ticketId: 't0',
			values
		};
		await rerender({ data, form: { save: saved } } as never);
		await rerender({ data, form: { save: conflict } } as never);
		expect(cards()[0]).not.toHaveTextContent('Old Save');
	});

	it('conflict: still says it when the tickets cannot be read again', () => {
		renderPage({ status: 'error' }, conflict);
		expect(screen.getByText(conflict.detail)).toHaveAttribute('role', 'alert');
	});

	it.each([
		['not_found', () => m['dayMember.invalidTitle']()],
		['throttled', () => m['dayMember.throttledTitle']()],
		['error', () => m['dayMember.errorTitle']()]
	] as const)('load %s', (status, title) => {
		renderPage({ status });
		expect(screen.getByRole('heading', { level: 1, name: title() })).toBeInTheDocument();
	});
});
