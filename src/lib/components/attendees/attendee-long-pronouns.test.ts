/**
 * Pronouns can have 100 characters and come from anonymous guests: the text has
 * to wrap, so it does not push the status and the actions out of view. jsdom has
 * no layout, so these tests hold the classes that make the wrap.
 */
import { render, screen } from '@testing-library/svelte';
import { describe, it, expect, vi } from 'vitest';
import type { RsvpDetailSchema } from '$lib/api/generated/types.gen';
import AttendeeCardList from './AttendeeCardList.svelte';
import AttendeeTable from './AttendeeTable.svelte';

const noop = vi.fn();
const props = (pronouns: string) => ({
	rsvps: [
		{
			id: 'r1',
			status: 'yes',
			user: { id: 'u1', known: true, display_name: 'Ada Byron', pronouns },
			created_at: '2026-01-01T00:00:00Z'
		} as unknown as RsvpDetailSchema
	],
	addMemberPending: false,
	tiersLoading: false,
	onMakeMember: noop,
	onEdit: noop,
	onDelete: noop,
	onBlacklist: noop
});

describe.each([
	['table', AttendeeTable],
	['cards', AttendeeCardList]
] as const)('long pronouns in the RSVP %s', (_view, component) => {
	it.each([
		['with spaces', 'they them '.repeat(10).trim().padEnd(100, 'x')],
		['without spaces', 'x'.repeat(100)]
	])('wraps a text of 100 characters %s, in full', (_kind, pronouns) => {
		expect(pronouns).toHaveLength(100);
		render(component, { props: props(pronouns) });

		const text = screen.getByText(`(${pronouns})`);
		const block = screen.getByTestId('rsvp-attendee');

		expect(block).toContainElement(text);
		expect(block).toHaveClass('min-w-0', 'break-words');
		expect(text).toHaveClass('min-w-0');
		expect(text.parentElement).toHaveClass('flex-wrap');
		expect(screen.getByText('Ada Byron')).toHaveClass('min-w-0');
		for (let node: HTMLElement | null = text; node; node = node.parentElement) {
			expect(node).not.toHaveClass('whitespace-nowrap');
			expect(node).not.toHaveClass('truncate');
		}
	});
});

describe('the RSVP table', () => {
	it('caps the text column and scrolls, so the actions stay reachable', () => {
		render(AttendeeTable, { props: props('x'.repeat(100)) });

		// `w-max`: a short name stays on one line, and long text is not squeezed.
		expect(screen.getByTestId('rsvp-attendee')).toHaveClass('w-max', 'max-w-xs');
		const wrapper = screen.getByRole('table').parentElement;
		expect(wrapper).toHaveClass('overflow-x-auto');
		expect(wrapper).not.toHaveClass('overflow-hidden');
	});
});
