import { render, screen, waitFor, within, cleanup } from '@testing-library/svelte';
import { userEvent } from '@testing-library/user-event';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { QueryClient } from '@tanstack/svelte-query';
import EventRSVP from './EventRSVP.svelte';
import QueryClientTestWrapper from '$lib/test-utils/QueryClientTestWrapper.svelte';

const rsvp = vi.hoisted(() => vi.fn());
const getEvent = vi.hoisted(() => vi.fn());
vi.mock('$lib/api/generated/sdk.gen', () => ({
	eventpublicattendanceRsvpEvent: rsvp,
	eventpublicdetailsGetEvent: getEvent,
	eventpublicticketsListTiers: vi.fn()
}));
vi.mock('$app/navigation', () => ({ invalidateAll: vi.fn(), goto: vi.fn() }));
vi.mock('$app/state', () => ({ page: { url: new URL('http://localhost/events/o/e') } }));

const RULES = { id: 'rules', text: 'I accept the house rules', required: true };
const PHOTOS = { id: 'photos', text: 'You may take photos of me', required: false };
const NEW_RULES = { id: 'rules-2', text: 'I accept the new house rules', required: true };

const ok = (status: string) => ({ data: { event_id: 'event-1', status }, error: undefined });
const refused = (code: string, ids: string[], detail = 'Server text') => ({
	data: undefined,
	error: { detail, code, checkbox_ids: ids }
});

interface Options {
	boxes?: unknown[];
	notes?: boolean;
	answer?: 'yes';
	note?: string;
}

function renderRsvp({ boxes = [RULES, PHOTOS], notes = false, answer, note }: Options = {}) {
	const event = {
		id: 'event-1',
		name: 'Test Event',
		slug: 'e',
		organization: { id: 'o', name: 'Org', slug: 'o' },
		accept_rsvp_notes: notes,
		checkboxes: boxes
	};
	render(QueryClientTestWrapper, {
		props: {
			client: new QueryClient({ defaultOptions: { mutations: { retry: false } } }),
			component: EventRSVP,
			componentProps: {
				eventId: 'event-1',
				eventName: 'Test Event',
				event,
				eventTokenDetails: { id: 'tok-1' },
				isAuthenticated: true,
				requiresTicket: false,
				userStatus: answer
					? { event_id: 'event-1', status: answer, note: note ?? '' }
					: { allowed: true, next_step: 'rsvp' }
			}
		}
	});
	return { event, user: userEvent.setup({ pointerEventsCheck: 0 }) };
}

type User = ReturnType<typeof userEvent.setup>;
const choose = (user: User, label: 'Yes' | 'Maybe' | 'No') =>
	user.click(screen.getByRole('button', { name: new RegExp(`^RSVP ${label} -`) }));
const confirm = (user: User) =>
	user.click(within(screen.getByRole('dialog')).getByRole('button', { name: /^RSVP Yes$/i }));
const box = (name: RegExp) => screen.getByRole('checkbox', { name });
const queryNote = () => screen.queryByLabelText(/note for the organizers/i);
const noteField = () => screen.getByLabelText(/note for the organizers/i);
const body = (call = 0) => rsvp.mock.calls[call][0].body;

describe('EventRSVP checkboxes (#1610)', () => {
	beforeEach(async () => {
		vi.clearAllMocks();
		rsvp.mockImplementation(({ path }) => Promise.resolve(ok(path.answer)));
		await new Promise((resolve) => setTimeout(resolve, 30));
		document.body.style.pointerEvents = '';
	});
	afterEach(() => cleanup());

	it('asks for the boxes on "yes", without a note field, and sends every box', async () => {
		const { user } = renderRsvp();
		await choose(user, 'Yes');

		const dialog = screen.getByRole('dialog', { name: 'Before you say yes' });
		expect(dialog).toHaveAccessibleDescription('Please read the points below.');
		expect(queryNote()).toBeNull();
		expect(rsvp).not.toHaveBeenCalled();
		await user.click(box(/house rules/));
		await confirm(user);

		await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
		expect(body()).toEqual({
			checkboxes: [
				{ id: 'rules', accepted: true },
				{ id: 'photos', accepted: false }
			]
		});
		expect(rsvp).toHaveBeenCalledOnce();
	});

	it('shows note and boxes together when the event takes notes', async () => {
		const { user } = renderRsvp({ notes: true });
		await choose(user, 'Yes');

		expect(screen.getByRole('dialog', { name: 'Confirm your RSVP' })).toBeInTheDocument();
		await user.click(box(/house rules/));
		await user.type(noteField(), 'hello');
		await confirm(user);

		await waitFor(() => expect(rsvp).toHaveBeenCalledOnce());
		expect(body()).toMatchObject({ note: 'hello' });
		expect(body().checkboxes).toHaveLength(2);
	});

	it.each(['No', 'Maybe'] as const)('never asks or sends boxes for "%s"', async (label) => {
		const { user } = renderRsvp();
		await choose(user, label);

		await waitFor(() => expect(rsvp).toHaveBeenCalledOnce());
		expect(screen.queryByRole('dialog')).toBeNull();
		expect(rsvp.mock.calls[0][0]).not.toHaveProperty('body');
	});

	it('shows only the note for "maybe" when the event takes notes', async () => {
		const { user } = renderRsvp({ notes: true });
		await choose(user, 'Maybe');

		expect(screen.queryByRole('checkbox')).toBeNull();
		await user.click(screen.getByRole('button', { name: /^RSVP Maybe$/i }));
		await waitFor(() => expect(rsvp).toHaveBeenCalledOnce());
		expect(body()).toEqual({ note: '' });
	});

	it('sends "yes" as before when the event has no boxes', async () => {
		const { user } = renderRsvp({ boxes: [] });
		await choose(user, 'Yes');

		await waitFor(() => expect(rsvp).toHaveBeenCalledOnce());
		expect(screen.queryByRole('dialog')).toBeNull();
		expect(rsvp.mock.calls[0][0]).not.toHaveProperty('body');
	});

	it('marks and focuses the missing required box, and sends nothing', async () => {
		const { user } = renderRsvp();
		await choose(user, 'Yes');
		await confirm(user);

		await waitFor(() => expect(box(/house rules/)).toHaveFocus());
		expect(box(/house rules/)).toHaveAttribute('aria-invalid', 'true');
		expect(box(/photos/)).not.toHaveAttribute('aria-invalid');
		expect(screen.getByText('Tick this box to continue.')).toBeInTheDocument();
		expect(rsvp).not.toHaveBeenCalled();
	});

	it('starts unticked and unmarked at each opening', async () => {
		const { user } = renderRsvp();
		await choose(user, 'Yes');
		await user.click(box(/photos/));
		await confirm(user);
		await user.click(screen.getByRole('button', { name: /^cancel$/i }));
		await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
		await choose(user, 'Yes');

		expect(box(/photos/)).not.toBeChecked();
		expect(box(/house rules/)).not.toHaveAttribute('aria-invalid');
	});

	it('sends no boxes for a repeated "yes"', async () => {
		const { user } = renderRsvp({ answer: 'yes' });
		await choose(user, 'Yes');

		await waitFor(() => expect(rsvp).toHaveBeenCalledOnce());
		expect(screen.queryByRole('dialog')).toBeNull();
		expect(rsvp.mock.calls[0][0]).not.toHaveProperty('body');
	});

	it('opens the boxes when the server wants them for a repeated "yes"', async () => {
		rsvp.mockResolvedValueOnce(refused('checkbox_required', ['rules']));
		const { user } = renderRsvp({ answer: 'yes' });
		await choose(user, 'Yes');

		await waitFor(() => expect(box(/house rules/)).toHaveFocus());
		expect(box(/house rules/)).toHaveAttribute('aria-invalid', 'true');
		expect(getEvent).not.toHaveBeenCalled();
		expect(screen.queryByText('RSVP Failed')).toBeNull();
	});

	// The trap: this 400 has a `detail`, like "notes are off".
	it('does not take a checkbox refusal for a note rejection', async () => {
		rsvp.mockResolvedValue(refused('checkbox_required', ['rules']));
		const { user } = renderRsvp({ answer: 'yes', notes: true, note: 'vegan' });
		await choose(user, 'Yes');
		expect(screen.queryByRole('checkbox')).toBeNull();
		await user.clear(noteField());
		await user.type(noteField(), 'two of us');
		await confirm(user);

		await waitFor(() => expect(box(/house rules/)).toHaveAttribute('aria-invalid', 'true'));
		expect(rsvp).toHaveBeenCalledOnce();
		expect(body()).toEqual({ note: 'two of us' });
		expect(noteField()).toHaveValue('two of us');
		expect(screen.queryByText('Server text')).toBeNull();
	});

	it('keeps the boxes in the retry without a note, and reads its refusal', async () => {
		rsvp
			.mockResolvedValueOnce({ error: { detail: 'Notes are off.' } })
			.mockResolvedValueOnce(refused('checkbox_required', ['rules']));
		const { user } = renderRsvp({ notes: true });
		await choose(user, 'Yes');
		await user.click(box(/house rules/));
		await user.type(noteField(), 'hi');
		await confirm(user);

		await waitFor(() => expect(rsvp).toHaveBeenCalledTimes(2));
		expect(body(1)).toEqual({ checkboxes: body(0).checkboxes });
		await waitFor(() => expect(box(/house rules/)).toHaveAttribute('aria-invalid', 'true'));
		expect(noteField()).toHaveValue('hi');
		expect(screen.queryByText('RSVP Failed')).toBeNull();
	});

	it('loads again and unticks all after checkbox_changed, then uses the new boxes', async () => {
		rsvp.mockResolvedValueOnce(refused('checkbox_changed', ['rules']));
		getEvent.mockResolvedValue({ data: { checkboxes: [NEW_RULES, PHOTOS] } });
		const { user, event } = renderRsvp({ notes: true });
		await choose(user, 'Yes');
		await user.click(box(/house rules/));
		await user.click(box(/photos/));
		await user.type(noteField(), 'keep');
		await confirm(user);

		expect(await screen.findByRole('alert')).toHaveTextContent('changed the checkboxes');
		await waitFor(() => expect(screen.getByRole('alert')).toHaveFocus());
		expect(getEvent).toHaveBeenCalledWith({
			path: { event_id: 'event-1' },
			headers: { 'X-Event-Token': 'tok-1' }
		});
		expect(box(/new house rules/)).not.toBeChecked();
		expect(box(/photos/)).not.toBeChecked();
		expect(noteField()).toHaveValue('keep');
		expect(event.checkboxes).toEqual([NEW_RULES, PHOTOS]);
		expect(screen.queryByText('RSVP Failed')).toBeNull();

		await user.click(box(/new house rules/));
		await confirm(user);
		await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
		expect(body(1).checkboxes).toEqual([
			{ id: 'rules-2', accepted: true },
			{ id: 'photos', accepted: false }
		]);
	});

	it('keeps the ticks of unchanged texts and never adds one', async () => {
		rsvp.mockResolvedValueOnce(refused('checkbox_required', ['rules-2']));
		getEvent.mockResolvedValue({ data: { checkboxes: [NEW_RULES, PHOTOS] } });
		const { user } = renderRsvp();
		await choose(user, 'Yes');
		await user.click(box(/house rules/));
		await user.click(box(/photos/));
		await confirm(user);

		expect(await screen.findByText(/checkboxes were updated/i)).toHaveAttribute('role', 'alert');
		await waitFor(() => expect(box(/new house rules/)).toHaveFocus());
		expect(box(/new house rules/)).not.toBeChecked();
		expect(box(/new house rules/)).toHaveAttribute('aria-invalid', 'true');
		expect(box(/photos/)).toBeChecked();
	});

	it('changes nothing when the reload fails', async () => {
		rsvp.mockResolvedValueOnce(refused('checkbox_changed', ['rules']));
		getEvent.mockResolvedValue({ error: { detail: 'down' } });
		const { user } = renderRsvp();
		await choose(user, 'Yes');
		await user.click(box(/house rules/));
		await confirm(user);

		expect(await screen.findByRole('alert')).toHaveTextContent(
			'We could not load the checkboxes again.'
		);
		expect(box(/house rules/)).toBeChecked();
		expect(screen.queryByText('RSVP Failed')).toBeNull();
	});

	it('shows the server text for checkbox_duplicate in the dialog', async () => {
		rsvp.mockResolvedValueOnce(refused('checkbox_duplicate', ['rules'], 'Sent two times.'));
		const { user } = renderRsvp();
		await choose(user, 'Yes');
		await user.click(box(/house rules/));
		await confirm(user);

		const dialog = screen.getByRole('dialog');
		expect(await within(dialog).findByRole('alert')).toHaveTextContent('Sent two times.');
		expect(screen.getAllByRole('alert')).toHaveLength(1);
		expect(box(/house rules/)).toBeChecked();
		// Nothing was written: the next "yes" is a first one and asks again.
		await user.click(screen.getByRole('button', { name: /^cancel$/i }));
		await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
		await choose(user, 'Yes');
		expect(screen.getByRole('dialog')).toBeInTheDocument();
	});
});
