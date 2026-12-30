import { render, screen, waitFor, within } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { QueryClient } from '@tanstack/svelte-query';
import { toast } from 'svelte-sonner';
import { invalidateAll } from '$app/navigation';
import QueryClientTestWrapper from '$lib/test-utils/QueryClientTestWrapper.svelte';
import AttendeesPage from './+page.svelte';
import {
	eventadminrsvpsCreateRsvp,
	eventadminrsvpsDeleteRsvp,
	eventadminrsvpsGetRsvp,
	eventadminrsvpsListRsvps,
	eventadminrsvpsUpdateRsvp
} from '$lib/api/generated/sdk.gen';

vi.mock('$lib/api/generated/sdk.gen', async (importOriginal) => ({
	...(await importOriginal<typeof import('$lib/api/generated/sdk.gen')>()),
	eventadminrsvpsCreateRsvp: vi.fn(),
	eventadminrsvpsDeleteRsvp: vi.fn(),
	eventadminrsvpsGetRsvp: vi.fn(),
	eventadminrsvpsListRsvps: vi.fn(),
	eventadminrsvpsUpdateRsvp: vi.fn()
}));
vi.mock('$app/navigation', () => ({ goto: vi.fn(), invalidateAll: vi.fn() }));
vi.mock('$app/stores', async () => {
	const { readable } = await import('svelte/store');
	return { page: readable({ data: { organization: { name: 'Org', slug: 'org' } } }) };
});
vi.mock('$lib/components/members/MemberCombobox.svelte', async () => ({
	default: (await import('$lib/test-utils/MemberComboboxStub.svelte')).default
}));
vi.mock('svelte-sonner', () => ({
	toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() }
}));

function rsvp(id: string, status: 'yes' | 'maybe' | 'no', name: string) {
	return {
		id,
		status,
		note: '',
		created_at: '2026-12-01T10:00:00Z',
		updated_at: '2026-12-01T10:00:00Z',
		membership: null,
		user: { id: `user-${id}`, first_name: name, last_name: 'Doe', display_name: `${name} Doe` }
	};
}

function pageData(overrides: Record<string, unknown> = {}, event: Record<string, unknown> = {}) {
	return {
		event: { id: 'evt-1', name: 'Party', status: 'open', waitlist_open: false, ...event },
		organization: { id: 'org-1', name: 'Org', slug: 'org' },
		rsvps: [rsvp('r1', 'yes', 'Alex')],
		filters: {},
		totalCount: 1,
		nextPage: null,
		previousPage: null,
		currentPage: 1,
		pageSize: 100,
		...overrides
	};
}

function renderPage(data = pageData()) {
	const client = new QueryClient({
		defaultOptions: { queries: { retry: false }, mutations: { retry: false } }
	});
	const view = render(QueryClientTestWrapper, {
		props: { client, component: AttendeesPage, componentProps: { data } }
	});
	const refresh = (next: ReturnType<typeof pageData>) =>
		view.rerender({ client, component: AttendeesPage, componentProps: { data: next } });
	return { user: userEvent.setup(), refresh };
}

type User = ReturnType<typeof userEvent.setup>;

async function createRsvp(user: User): Promise<void> {
	await user.click(screen.getByRole('button', { name: 'Add attendee' }));
	const dialog = await screen.findByRole('dialog');
	await user.click(within(dialog).getByRole('button', { name: 'pick member' }));
	await user.click(within(dialog).getByRole('button', { name: 'Add attendee' }));
}

/** Change Alex's RSVP to "no" in the edit dialog and submit it. */
async function updateRsvp(user: User): Promise<void> {
	// The table and the mobile card list are both in the DOM.
	await user.click(screen.getAllByRole('button', { name: /edit rsvp/i })[0]);
	const dialog = await screen.findByRole('dialog');
	await user.click(within(dialog).getAllByRole('radio')[2]);
	await user.click(within(dialog).getByRole('button', { name: /update/i }));
}

async function deleteRsvp(user: User): Promise<void> {
	await user.click(screen.getAllByRole('button', { name: /delete rsvp/i })[0]);
	const dialog = await screen.findByRole('dialog');
	await user.click(within(dialog).getByRole('button', { name: 'Delete' }));
}

function saved(holderBanned: boolean): never {
	return { data: { ...rsvp('r1', 'no', 'Alex'), holder_banned: holderBanned } } as never;
}

function refused(): never {
	return { error: { detail: 'This event is cancelled.' }, response: { status: 400 } } as never;
}

/** Longer than the 200 ms delay of the warning. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 350));

const WARNING = 'RSVP saved. This person is banned from Org: keep the RSVP, or delete it.';
const UNKNOWN =
	'We got no clear answer from the server. Reload the page and check whether this was saved before you try again.';
const OUTAGES: [string, unknown][] = [
	['a server failure', { error: { detail: 'Oops' }, response: { status: 502 } }],
	['a lost response', { error: new TypeError('Failed to fetch') }]
];
const lasting = { description: 'Alex Doe', duration: Number.POSITIVE_INFINITY, closeButton: true };

const reload = vi.fn();
const alertSpy = vi.fn();
const originalLocation = window.location;

beforeEach(() => {
	vi.clearAllMocks();
	vi.mocked(eventadminrsvpsListRsvps).mockResolvedValue({ data: { results: [] } } as never);
	Object.defineProperty(window, 'location', {
		configurable: true,
		value: { ...originalLocation, reload }
	});
	vi.stubGlobal('alert', alertSpy);
});
afterEach(() => {
	Object.defineProperty(window, 'location', { configurable: true, value: originalLocation });
	vi.unstubAllGlobals();
});

describe.each([
	['create', createRsvp, eventadminrsvpsCreateRsvp, 'The RSVP was not created'],
	['update', updateRsvp, eventadminrsvpsUpdateRsvp, 'The RSVP was not changed']
])('admin attendees page: %s an RSVP', (_name, act, operation, failureTitle) => {
	it('warns instead of the success toast when the person is banned', async () => {
		vi.mocked(operation).mockResolvedValue(saved(true));
		await act(renderPage().user);

		await waitFor(() => expect(toast.warning).toHaveBeenCalledExactlyOnceWith(WARNING, lasting));
		expect(toast.success).not.toHaveBeenCalled();
		expect(invalidateAll).toHaveBeenCalledOnce();
		expect(reload).not.toHaveBeenCalled();
	});

	it('reports success, with no warning, when the person is not banned', async () => {
		vi.mocked(operation).mockResolvedValue(saved(false));
		await act(renderPage().user);

		await waitFor(() => expect(toast.success).toHaveBeenCalledExactlyOnceWith('RSVP saved'));
		await settle();
		expect(toast.warning).not.toHaveBeenCalled();
		expect(invalidateAll).toHaveBeenCalledOnce();
		expect(reload).not.toHaveBeenCalled();
		await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
	});

	it('shows the title and the backend reason, and keeps the dialog open', async () => {
		vi.mocked(operation).mockResolvedValue(refused());
		await act(renderPage().user);

		await waitFor(() =>
			expect(toast.error).toHaveBeenCalledExactlyOnceWith(failureTitle, {
				description: 'This event is cancelled.'
			})
		);
		expect(screen.getByRole('dialog')).toBeInTheDocument();
		expect(invalidateAll).toHaveBeenCalledOnce();
		expect(alertSpy).not.toHaveBeenCalled();
	});

	it.each(OUTAGES)(
		'does not say that nothing was saved after %s, and keeps the dialog',
		async (_case, answer) => {
			vi.mocked(operation).mockResolvedValue(answer as never);
			await act(renderPage().user);

			await waitFor(() => expect(toast.error).toHaveBeenCalledExactlyOnceWith(UNKNOWN));
			// A refresh during an outage would replace the page with an error.
			expect(invalidateAll).not.toHaveBeenCalled();
			expect(screen.getByRole('dialog')).toBeInTheDocument();
		}
	);

	it('names the organization of the change when the page changes before the answer', async () => {
		let respond!: (value: never) => void;
		vi.mocked(operation).mockReturnValue(
			new Promise<never>((resolve) => (respond = resolve)) as never
		);
		const { user, refresh } = renderPage();
		await act(user);
		await waitFor(() => expect(operation).toHaveBeenCalledOnce());
		await refresh(pageData({ organization: { id: 'org-2', name: 'Other', slug: 'other' } }));
		respond(saved(true));

		await waitFor(() => expect(toast.warning).toHaveBeenCalledExactlyOnceWith(WARNING, lasting));
		expect(toast.error).not.toHaveBeenCalled();
	});
});

describe('admin attendees page: delete an RSVP', () => {
	it('reports the delete and refreshes the data without a page reload', async () => {
		vi.mocked(eventadminrsvpsDeleteRsvp).mockResolvedValue({ data: undefined } as never);
		await deleteRsvp(renderPage().user);

		await waitFor(() => expect(invalidateAll).toHaveBeenCalledOnce());
		expect(toast.success).toHaveBeenCalledExactlyOnceWith('RSVP deleted');
		expect(reload).not.toHaveBeenCalled();
		expect(alertSpy).not.toHaveBeenCalled();
	});

	it('shows the title and the backend reason when the delete fails', async () => {
		vi.mocked(eventadminrsvpsDeleteRsvp).mockResolvedValue(refused());
		await deleteRsvp(renderPage().user);

		await waitFor(() =>
			expect(toast.error).toHaveBeenCalledExactlyOnceWith('Failed to delete RSVP', {
				description: 'This event is cancelled.'
			})
		);
		expect(invalidateAll).toHaveBeenCalledOnce();
		expect(alertSpy).not.toHaveBeenCalled();
	});

	it.each(OUTAGES)('does not say that nothing was deleted after %s', async (_case, answer) => {
		vi.mocked(eventadminrsvpsDeleteRsvp).mockResolvedValue(answer as never);
		await deleteRsvp(renderPage().user);

		await waitFor(() => expect(toast.error).toHaveBeenCalledExactlyOnceWith(UNKNOWN));
		expect(invalidateAll).not.toHaveBeenCalled();
	});
});

describe('admin attendees page: refreshed data', () => {
	/** The number beside a label of the stats cards. */
	function stat(label: RegExp): string {
		const node = screen.getAllByText(label)[0];
		return node.parentElement?.textContent?.match(/\d+/)?.[0] ?? '';
	}

	it('follows the new data: counts, total and waitlist link', async () => {
		const { refresh } = renderPage();
		expect(screen.queryByRole('link', { name: /waitlist/i })).not.toBeInTheDocument();
		expect(stat(/^Yes$/i)).toBe('1');

		await refresh(
			pageData(
				{
					rsvps: [rsvp('r1', 'no', 'Alex'), rsvp('r2', 'maybe', 'Bo'), rsvp('r3', 'maybe', 'Cy')],
					totalCount: 7
				},
				{ waitlist_open: true }
			)
		);

		expect(stat(/^Yes$/i)).toBe('0');
		expect(stat(/^Maybe$/i)).toBe('2');
		expect(stat(/^No$/i)).toBe('1');
		expect(stat(/^Total/i)).toBe('7');
		expect(screen.getByRole('link', { name: /waitlist/i })).toBeInTheDocument();
	});

	it('still lets staff change an RSVP to "no" on a cancelled event', async () => {
		vi.mocked(eventadminrsvpsUpdateRsvp).mockResolvedValue(saved(false));
		await updateRsvp(renderPage(pageData({}, { status: 'cancelled' })).user);

		await waitFor(() => expect(eventadminrsvpsUpdateRsvp).toHaveBeenCalledOnce());
		expect(vi.mocked(eventadminrsvpsUpdateRsvp).mock.calls[0][0]).toMatchObject({
			path: { event_id: 'evt-1', rsvp_id: 'r1' },
			body: { status: 'no' }
		});
	});

	it.each([
		['cancelled', { status: 'cancelled' }],
		['finished', { end: '2020-01-01T10:00:00Z' }]
	])('offers no new "yes" on a %s event (#1597)', async (_name, event) => {
		const { user } = renderPage(pageData({ rsvps: [rsvp('r1', 'no', 'Alex')] }, event));
		expect(screen.queryByRole('button', { name: 'Add attendee' })).toBeNull();

		await user.click(screen.getAllByRole('button', { name: /edit rsvp/i })[0]);
		const radios = within(await screen.findByRole('dialog')).getAllByRole('radio');
		expect(radios.map((radio) => (radio as HTMLInputElement).value)).toEqual(['maybe', 'no']);
	});

	it.each([
		['cancelled', { status: 'cancelled' }],
		['finished', { end: '2020-01-01T10:00:00Z' }]
	])('keeps an existing "yes" visible on a %s event (#1597)', async (_name, event) => {
		const { user } = renderPage(pageData({}, event));
		await user.click(screen.getAllByRole('button', { name: /edit rsvp/i })[0]);
		const dialog = await screen.findByRole('dialog');
		const radios = within(dialog).getAllByRole<HTMLInputElement>('radio');
		expect(radios.map((radio) => radio.value)).toEqual(['yes', 'maybe', 'no']);
		expect(radios[0]).toBeChecked();
	});
});

describe('admin attendees page: stored checkbox answers', () => {
	it('reads the RSVP of the row and shows its answers', async () => {
		vi.mocked(eventadminrsvpsGetRsvp).mockResolvedValue({
			data: {
				checkbox_answers: [
					{ scope: 'event', text: 'House rules.', required: true, accepted: true }
				],
				checkbox_answered_at: '2026-12-01T10:00:00Z'
			}
		} as never);
		const { user } = renderPage(
			pageData({ rsvps: [{ ...rsvp('r1', 'yes', 'Alex'), has_checkbox_answers: true }] })
		);

		const [open] = screen.getAllByRole('button', { name: 'Checkbox answers of Alex Doe' });
		await user.click(open);

		const dialog = await screen.findByRole('dialog', { name: 'Checkbox answers of Alex Doe' });
		expect(await within(dialog).findByText('House rules.')).toBeInTheDocument();
		expect(eventadminrsvpsGetRsvp).toHaveBeenCalledExactlyOnceWith(
			expect.objectContaining({ path: { event_id: 'evt-1', rsvp_id: 'r1' } })
		);
	});
});
