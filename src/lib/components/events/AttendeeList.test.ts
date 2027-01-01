import { fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { QueryClient } from '@tanstack/svelte-query';
import AttendeeList from './AttendeeList.svelte';
import { isOnGuestList, showsHiddenFromGuestsHint } from './hidden-host-hint';
import {
	DISMISSED_STORAGE_KEY,
	resetDismissedForTests
} from '$lib/utils/admin-warnings/dismissed.svelte';
import QueryClientTestWrapper from '$lib/test-utils/QueryClientTestWrapper.svelte';
import {
	eventpublicdetailsGetEventAttendees,
	eventpublicdetailsGetPronounDistribution
} from '$lib/api';

vi.mock('$lib/api', () => ({
	eventpublicdetailsGetEventAttendees: vi.fn(),
	eventpublicdetailsGetPronounDistribution: vi.fn()
}));

function mockAttendees(displayNames: string[]) {
	vi.mocked(eventpublicdetailsGetEventAttendees).mockResolvedValue({
		data: { results: displayNames.map((display_name) => ({ display_name })), next: null }
	} as unknown as ReturnType<typeof eventpublicdetailsGetEventAttendees>);
}

function renderList(props: Record<string, unknown>) {
	const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
	return render(QueryClientTestWrapper, {
		props: { client, component: AttendeeList, componentProps: { eventId: 'e1', ...props } }
	});
}

describe('AttendeeList — guest-list disclosure', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		vi.mocked(eventpublicdetailsGetPronounDistribution).mockResolvedValue({
			data: {}
		} as unknown as ReturnType<typeof eventpublicdetailsGetPronounDistribution>);
	});

	it('renders the attendees when the guest list is disclosed', async () => {
		mockAttendees(['Ada Lovelace']);

		renderList({ totalAttendees: 1, isAuthenticated: true, listDisclosed: true });

		await waitFor(() => expect(screen.getByText('Ada Lovelace')).toBeInTheDocument());
	});

	// #690: `visibility_settings.show_attendee_list === false`. The backend
	// already serves an empty page; skipping the request keeps the "hidden" copy
	// from arriving behind a spinner.
	it('shows the hidden-list copy and never queries when the guest list is withheld', async () => {
		mockAttendees(['Ada Lovelace']);

		renderList({ totalAttendees: null, isAuthenticated: true, listDisclosed: false });

		expect(await screen.findByText(/hidden/i)).toBeInTheDocument();
		expect(screen.queryByText('Ada Lovelace')).not.toBeInTheDocument();
		expect(eventpublicdetailsGetEventAttendees).not.toHaveBeenCalled();
	});

	it('defaults to disclosed when the caller does not say', async () => {
		mockAttendees(['Ada Lovelace']);

		renderList({ totalAttendees: 1, isAuthenticated: true });

		await waitFor(() => expect(eventpublicdetailsGetEventAttendees).toHaveBeenCalled());
	});
});

// Pronouns can have 100 characters. On a phone the list is in the page grid,
// where `truncate` widens the page instead of cutting the text.
describe('AttendeeList with long pronouns', () => {
	const pronouns = 'x'.repeat(100);

	it('wraps them in the short list and in the full list', async () => {
		vi.mocked(eventpublicdetailsGetEventAttendees).mockResolvedValue({
			data: {
				results: Array.from({ length: 12 }, (_, i) => ({ display_name: `Guest ${i}`, pronouns })),
				next: null
			}
		} as unknown as ReturnType<typeof eventpublicdetailsGetEventAttendees>);
		renderList({ totalAttendees: 12, isAuthenticated: true });

		const short = await screen.findAllByText(`(${pronouns})`);
		expect(short.length).toBeLessThan(12);
		await userEvent.click(screen.getByRole('button', { name: /show all|view all/i }));
		const full = screen.getAllByText(`(${pronouns})`);
		expect(full).toHaveLength(12);

		for (const text of [...short, ...full]) {
			expect(text).toHaveClass('[overflow-wrap:anywhere]');
			expect(text).not.toHaveClass('truncate');
		}
	});
});

describe('AttendeeList — host and staff labels', () => {
	beforeEach(() => vi.clearAllMocks());

	function mockPeople(people: { display_name: string; role: string | null }[]) {
		vi.mocked(eventpublicdetailsGetEventAttendees).mockResolvedValue({
			data: { results: people, next: null }
		} as unknown as ReturnType<typeof eventpublicdetailsGetEventAttendees>);
	}

	it('labels the owner "Host" and staff "Staff", and no one else', async () => {
		mockPeople([
			{ display_name: 'Olive', role: 'owner' },
			{ display_name: 'Sam', role: 'staff' },
			{ display_name: 'Gus', role: null }
		]);
		renderList({ totalAttendees: 3, isAuthenticated: true });

		await screen.findByText('Olive');
		const badges = screen.getAllByTestId('status-badge');
		expect(badges.map((b) => b.textContent?.trim())).toEqual(['Host', 'Staff']);
		expect(badges[0].parentElement).toHaveTextContent('Olive');
		expect(badges[1].parentElement).toHaveTextContent('Sam');
		// The labels come with the list: one request, none per person.
		expect(eventpublicdetailsGetEventAttendees).toHaveBeenCalledTimes(1);
	});

	it('keeps the label after "Show all"', async () => {
		mockPeople([
			...Array.from({ length: 10 }, (_, i) => ({ display_name: `Guest ${i}`, role: null })),
			{ display_name: 'Sam', role: 'staff' }
		]);
		renderList({ totalAttendees: 11, isAuthenticated: true });

		await screen.findByText('Guest 0');
		expect(screen.queryByTestId('status-badge')).not.toBeInTheDocument();
		await userEvent.click(screen.getByRole('button', { name: /show all/i }));
		expect(screen.getByTestId('status-badge')).toHaveTextContent('Staff');
	});
});

describe('AttendeeList — hint for hosts whom guests do not see', () => {
	const props = {
		totalAttendees: 1,
		isAuthenticated: true,
		userVisibility: 'never',
		showHiddenHint: true
	};

	beforeEach(() => {
		vi.clearAllMocks();
		window.localStorage.clear();
		resetDismissedForTests();
		mockAttendees(['Ada Lovelace']);
	});

	it('shows the hint with a link to the setting, only when asked to', async () => {
		const { unmount } = renderList(props);
		const hint = await screen.findByTestId('hidden-from-guests-hint');
		expect(
			within(hint).getByRole('link', { name: 'Change your visibility' }).getAttribute('href')
		).toContain('/account/settings');
		unmount();

		renderList({ ...props, showHiddenHint: false });
		await screen.findByText('Ada Lovelace');
		expect(screen.queryByTestId('hidden-from-guests-hint')).not.toBeInTheDocument();
	});

	it('dismisses both copies, moves focus, and stays away', async () => {
		renderList(props);
		renderList(props);
		const [button] = await screen.findAllByRole('button', { name: 'Dismiss' });
		button.focus();
		await userEvent.keyboard('{Enter}');

		expect(screen.queryByTestId('hidden-from-guests-hint')).not.toBeInTheDocument();
		expect(document.activeElement).toBe(
			screen.getAllByRole('link', { name: 'Manage visibility' })[0]
		);
		expect(window.localStorage.getItem(DISMISSED_STORAGE_KEY)).toContain('hidden-from-guests');

		resetDismissedForTests();
		renderList(props);
		await screen.findAllByText('Ada Lovelace');
		expect(screen.queryByTestId('hidden-from-guests-hint')).not.toBeInTheDocument();
	});

	it('stays away on another event after a dismissal', async () => {
		const { unmount } = renderList(props);
		await userEvent.click(await screen.findByRole('button', { name: 'Dismiss' }));
		unmount();

		resetDismissedForTests();
		renderList({ ...props, eventId: 'e2' });
		await screen.findByText('Ada Lovelace');
		expect(screen.queryByTestId('hidden-from-guests-hint')).not.toBeInTheDocument();
	});
});

describe('AttendeeList — more than one page (#1652)', () => {
	beforeEach(() => vi.clearAllMocks());

	type Response = ReturnType<typeof eventpublicdetailsGetEventAttendees>;

	/** Serves `pages` by page number; `count` is the total at the time of the request. */
	function mockPages(pages: () => string[][]) {
		vi.mocked(eventpublicdetailsGetEventAttendees).mockImplementation(((options: {
			query?: { page?: number };
		}) => {
			const all = pages();
			const page = options.query?.page ?? 1;
			if (page > all.length) return Promise.resolve({ error: { detail: 'Invalid page.' } });
			return Promise.resolve({
				data: {
					count: all.flat().length,
					next: page < all.length ? `?page=${page + 1}` : null,
					results: all[page - 1].map((display_name) => ({ display_name }))
				}
			});
		}) as unknown as () => Response);
	}

	async function showAllThenLoadMore() {
		await userEvent.click(await screen.findByRole('button', { name: /show all/i }));
		await userEvent.click(screen.getByRole('button', { name: /load more/i }));
	}

	const names = () =>
		Array.from(document.querySelectorAll('section p.font-bold'), (p) => p.textContent);

	/** Holds the second read of the pages, until the returned function is called. */
	function holdReread() {
		const serve = vi.mocked(eventpublicdetailsGetEventAttendees).getMockImplementation() as (
			...args: unknown[]
		) => Response;
		let release: (() => void) | undefined;
		let calls = 0;
		vi.mocked(eventpublicdetailsGetEventAttendees).mockImplementation(((options: unknown) => {
			if (++calls !== 2) return serve(options);
			return new Promise((done) => (release = () => done(serve(options))));
		}) as unknown as () => Response);
		return () => release?.();
	}

	it('adds the next page below the first and moves focus to the first new name', async () => {
		mockPages(() => [['Ada', 'Bob'], ['Cleo']]);
		renderList({ totalAttendees: 3, isAuthenticated: true });

		await showAllThenLoadMore();

		await waitFor(() => expect(names()).toEqual(['Ada', 'Bob', 'Cleo']));
		expect(screen.queryByRole('button', { name: /load more/i })).not.toBeInTheDocument();
		await waitFor(() =>
			expect(document.activeElement).toBe(screen.getByText('Cleo').closest('[data-attendee]'))
		);
	});

	it('keeps focus on "Load more" while there are more pages', async () => {
		mockPages(() => [['Ada'], ['Bob'], ['Cleo']]);
		renderList({ totalAttendees: 3, isAuthenticated: true });
		// One name per page: "Show all" is there because a next page exists.
		await showAllThenLoadMore();

		await waitFor(() => expect(names()).toEqual(['Ada', 'Bob']));
		expect(screen.getByRole('button', { name: /load more/i })).toHaveFocus();
	});

	it('shows no person twice when people move and the total stays the same', async () => {
		let pages = [['Bob', 'Cleo'], ['Dan']];
		mockPages(() => pages);
		renderList({ totalAttendees: 3, isAuthenticated: true });
		await screen.findByText('Bob');

		// Ada joins and Dan leaves before the second page is read.
		pages = [['Ada', 'Bob'], ['Cleo']];
		await showAllThenLoadMore();

		await waitFor(() => expect(names()).toEqual(['Ada', 'Bob', 'Cleo']));
	});

	it('removes "Load more" when the next page does not exist any more', async () => {
		let pages = [['Ada'], ['Bob']];
		mockPages(() => pages);
		renderList({ totalAttendees: 2, isAuthenticated: true });
		await screen.findByText('Ada');

		pages = [['Ada']];
		await showAllThenLoadMore();

		await waitFor(() =>
			expect(screen.queryByRole('button', { name: /load more/i })).not.toBeInTheDocument()
		);
		expect(names()).toEqual(['Ada']);
		// No new person, so the focus goes to the last one.
		await waitFor(() =>
			expect(document.activeElement).toBe(screen.getByText('Ada').closest('[data-attendee]'))
		);
	});

	it('keeps the focus on the button until the pages are read again', async () => {
		mockPages(() => [['Ada'], ['Bob']]);
		renderList({ totalAttendees: 2, isAuthenticated: true });
		await screen.findByText('Ada');
		const release = holdReread();

		await showAllThenLoadMore();

		await waitFor(() => expect(screen.getByText('Bob')).toBeInTheDocument());
		expect(screen.getByRole('button', { name: /loading|load more/i })).toHaveFocus();
		release();
		await waitFor(() =>
			expect(document.activeElement).toBe(screen.getByText('Bob').closest('[data-attendee]'))
		);
	});

	it.each([
		['clicks', (el: Element) => userEvent.click(el)],
		['scrolls', (el: Element) => fireEvent.wheel(el)],
		['presses a key', (el: Element) => fireEvent.keyDown(el, { key: 'PageDown' })]
	])('leaves the focus alone when the person %s elsewhere during the load', async (_, act) => {
		mockPages(() => [['Ada'], ['Bob']]);
		renderList({ totalAttendees: 2, isAuthenticated: true });
		await screen.findByText('Ada');
		const release = holdReread();

		await showAllThenLoadMore();
		await screen.findByText('Bob');
		// A browser that does not focus a clicked button leaves the focus on the body.
		(document.activeElement as HTMLElement).blur();
		await act(screen.getByRole('heading', { name: /coming/i }));
		release();

		await waitFor(() =>
			expect(screen.queryByRole('button', { name: /loading/i })).not.toBeInTheDocument()
		);
		await new Promise((done) => setTimeout(done, 0));
		expect(document.body).toHaveFocus();
	});

	it('moves focus to the new name when the clicked button never got the focus', async () => {
		mockPages(() => [['Ada'], ['Bob']]);
		renderList({ totalAttendees: 2, isAuthenticated: true });
		await screen.findByText('Ada');
		const release = holdReread();

		await showAllThenLoadMore();
		await screen.findByText('Bob');
		(document.activeElement as HTMLElement).blur();
		release();

		await waitFor(() =>
			expect(document.activeElement).toBe(screen.getByText('Bob').closest('[data-attendee]'))
		);
	});

	it('keeps the names and the button when the next page fails', async () => {
		mockPages(() => [['Ada'], ['Bob']]);
		renderList({ totalAttendees: 2, isAuthenticated: true });
		await screen.findByText('Ada');
		vi.mocked(eventpublicdetailsGetEventAttendees).mockResolvedValue({
			error: {}
		} as unknown as Awaited<Response>);

		await showAllThenLoadMore();

		await waitFor(() => expect(eventpublicdetailsGetEventAttendees).toHaveBeenCalledTimes(3));
		expect(names()).toEqual(['Ada']);
		expect(screen.queryByText(/failed to load/i)).not.toBeInTheDocument();
		expect(screen.getByRole('button', { name: /load more/i })).toBeInTheDocument();
	});

	it('reads again only once per "Load more" when the list keeps changing', async () => {
		let calls = 0;
		mockPages(() => [['Ada'], Array.from({ length: ++calls }, (_, i) => `Guest ${i}`)]);
		renderList({ totalAttendees: 3, isAuthenticated: true });

		await showAllThenLoadMore();

		// First page, next page, then both pages one more time.
		await waitFor(() => expect(eventpublicdetailsGetEventAttendees).toHaveBeenCalledTimes(4));
		await new Promise((done) => setTimeout(done, 50));
		expect(eventpublicdetailsGetEventAttendees).toHaveBeenCalledTimes(4);
	});

	it('reads every page again when the list moved between the pages', async () => {
		let pages = [['Bob', 'Cleo'], ['Dan']];
		mockPages(() => pages);
		renderList({ totalAttendees: 3, isAuthenticated: true });
		await screen.findByText('Bob');

		// Ada answers before the second page is read, so Cleo moves to it.
		pages = [
			['Ada', 'Bob'],
			['Cleo', 'Dan']
		];
		await showAllThenLoadMore();

		await waitFor(() => expect(names()).toEqual(['Ada', 'Bob', 'Cleo', 'Dan']));
	});
});

describe('showsHiddenFromGuestsHint', () => {
	const tickets = (status: string) => ({ tickets: [{ status }], can_purchase_more: true });
	const base = {
		isOwner: true,
		isStaff: false,
		userVisibility: 'never' as const,
		userStatus: tickets('active') as never,
		guestsSeeList: true
	};

	it('shows for an owner or staff who attends with "never"', () => {
		expect(showsHiddenFromGuestsHint(base)).toBe(true);
		expect(showsHiddenFromGuestsHint({ ...base, isOwner: false, isStaff: true })).toBe(true);
	});

	it('does not show for guests, another setting, or a setting that did not load', () => {
		expect(showsHiddenFromGuestsHint({ ...base, isOwner: false })).toBe(false);
		for (const userVisibility of [
			'always',
			'to_members',
			'to_invitees',
			'to_both',
			null
		] as const) {
			expect(showsHiddenFromGuestsHint({ ...base, userVisibility })).toBe(false);
		}
	});

	it('does not show when the event hides its guest list from guests', () => {
		expect(showsHiddenFromGuestsHint({ ...base, guestsSeeList: false })).toBe(false);
	});

	it('does not show for an owner with only a pending ticket', () => {
		expect(showsHiddenFromGuestsHint({ ...base, userStatus: tickets('pending') as never })).toBe(
			false
		);
	});

	it.each([
		[tickets('active'), true],
		[tickets('checked_in'), true],
		[tickets('pending'), false],
		[tickets('cancelled'), false],
		[{ tickets: [], rsvp: { status: 'yes' } }, true],
		[{ tickets: [], rsvp: { status: 'maybe' } }, false],
		[{ tickets: [], rsvp: { status: 'no' } }, false],
		[{ status: 'yes' }, true],
		[{ status: 'active', tier: {} }, true],
		[{ status: 'pending', tier: {} }, false],
		[null, false]
	])('counts %j as on the guest list: %s', (status, expected) => {
		expect(isOnGuestList(status as never)).toBe(expected);
	});
});
