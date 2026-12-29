import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import * as m from '$lib/paraglide/messages.js';
import type { RsvpDetailSchema } from '$lib/api/generated/types.gen';
import AttendeeCardList from './AttendeeCardList.svelte';
import AttendeeTable from './AttendeeTable.svelte';

function rsvp(id: string, name: string, hasAnswers: boolean): RsvpDetailSchema {
	return {
		id,
		status: 'no',
		created_at: '2026-12-01T10:00:00Z',
		has_checkbox_answers: hasAnswers,
		user: { id: `user-${id}`, display_name: name }
	} as unknown as RsvpDetailSchema;
}

const noop = vi.fn();

describe.each([
	['AttendeeTable', AttendeeTable],
	['AttendeeCardList', AttendeeCardList]
])('%s checkbox answers action', (_name, component) => {
	it('is offered only for the RSVP with answers, and calls with that row', async () => {
		const onShowAnswers = vi.fn();
		const rows = [rsvp('r1', 'Alex Doe', false), rsvp('r2', 'Bo Doe', true)];
		render(component, {
			props: {
				rsvps: rows,
				addMemberPending: false,
				tiersLoading: false,
				onMakeMember: noop,
				onEdit: noop,
				onDelete: noop,
				onBlacklist: noop,
				onShowAnswers
			}
		});

		expect(
			screen.queryByRole('button', {
				name: m['checkboxes.answersOpenFor']({ name: 'Alex Doe' })
			})
		).not.toBeInTheDocument();
		await userEvent
			.setup()
			.click(
				screen.getByRole('button', { name: m['checkboxes.answersOpenFor']({ name: 'Bo Doe' }) })
			);

		expect(onShowAnswers).toHaveBeenCalledExactlyOnceWith(rows[1]);
	});
});
