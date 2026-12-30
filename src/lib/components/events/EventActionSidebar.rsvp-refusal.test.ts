import { render, screen, waitFor, within, cleanup } from '@testing-library/svelte';
import { userEvent } from '@testing-library/user-event';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { QueryClient } from '@tanstack/svelte-query';
import * as m from '$lib/paraglide/messages.js';
import Harness from './EventActionSidebar.rsvp-refusal.harness.svelte';
import QueryClientTestWrapper from '$lib/test-utils/QueryClientTestWrapper.svelte';

const rsvp = vi.hoisted(() => vi.fn());
const getEvent = vi.hoisted(() => vi.fn());
vi.mock('$lib/api/generated/sdk.gen', async (importOriginal) => ({
	...(await importOriginal<Record<string, unknown>>()),
	eventpublicattendanceRsvpEvent: rsvp,
	eventpublicdetailsGetEvent: getEvent
}));
vi.mock('$app/navigation', () => ({ invalidateAll: vi.fn(), goto: vi.fn() }));
vi.mock('$app/state', () => ({
	page: { url: new URL('http://localhost/events/o/e'), data: {} }
}));

const RULES = { id: 'rules', text: 'I accept the house rules', required: true };
const PHOTOS = { id: 'photos', text: 'You may take photos of me', required: false };

const ok = (status: string) => ({ data: { event_id: 'event-1', status }, error: undefined });
const refused = (code: string, ids: string[]) => ({
	data: undefined,
	error: { detail: 'Server text', code, checkbox_ids: ids }
});

interface Options {
	boxes?: unknown[];
	notes?: boolean;
	status?: 'maybe' | 'yes';
	token?: string;
}

function renderSidebar({ boxes = [RULES, PHOTOS], notes = true, status, token }: Options = {}) {
	const event = {
		id: 'event-1',
		name: 'Test Event',
		slug: 'e',
		status: 'open',
		start: '2030-12-01T18:00:00Z',
		end: '2030-12-01T22:00:00Z',
		attendee_count: 10,
		requires_ticket: false,
		organization: { id: 'o', name: 'Org', slug: 'o' },
		accept_rsvp_notes: notes,
		checkboxes: boxes
	};
	render(QueryClientTestWrapper, {
		props: {
			client: new QueryClient({ defaultOptions: { mutations: { retry: false } } }),
			component: Harness,
			componentProps: {
				event,
				userStatus: status ? { event_id: 'event-1', status } : { allowed: true, next_step: 'rsvp' },
				isAuthenticated: true,
				userPermissions: null,
				eventTokenDetails: token ? { id: token } : null,
				canAttendWithoutLogin: false
			}
		}
	});
	return { event, user: userEvent.setup({ pointerEventsCheck: 0 }) };
}

type User = ReturnType<typeof userEvent.setup>;
const yesButton = () => screen.getByRole('button', { name: /^RSVP Yes -/ });
const chooseYes = (user: User) => user.click(yesButton());
const dialog = () => screen.getByRole('dialog');
const confirm = (user: User) =>
	user.click(within(dialog()).getByRole('button', { name: /^RSVP Yes$/i }));
const box = (name: RegExp) => within(dialog()).getByRole('checkbox', { name });
const noteField = () => within(dialog()).getByLabelText(/note for the organizers/i);
const attending = () => screen.queryByText(/you're attending/i);

/** A request that answers only when the test says so. */
function holdRequest(): (value: unknown) => void {
	let answer: (value: unknown) => void = vi.fn();
	rsvp.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
	return (value) => answer(value);
}

describe('EventActionSidebar: a refused "yes" keeps its dialog', () => {
	beforeEach(async () => {
		vi.clearAllMocks();
		rsvp.mockImplementation(({ path }) => Promise.resolve(ok(path.answer)));
		await new Promise((resolve) => setTimeout(resolve, 30));
		document.body.style.pointerEvents = '';
	});
	afterEach(() => cleanup());

	it('keeps the dialog and the note after checkbox_changed, and unticks', async () => {
		rsvp.mockResolvedValueOnce(refused('checkbox_changed', ['rules']));
		getEvent.mockResolvedValue({ data: { checkboxes: [RULES, PHOTOS] } });
		const { user } = renderSidebar();
		await chooseYes(user);
		await user.click(box(/house rules/));
		await user.click(box(/photos/));
		await user.type(noteField(), 'keep me');
		await confirm(user);

		expect(await screen.findByText(/changed the checkboxes/)).toHaveAttribute('role', 'alert');
		expect(box(/house rules/)).not.toBeChecked();
		expect(box(/photos/)).not.toBeChecked();
		expect(noteField()).toHaveValue('keep me');
		expect(attending()).toBeNull();
	});

	it('marks the box after checkbox_required', async () => {
		rsvp.mockResolvedValueOnce(refused('checkbox_required', ['photos']));
		// The box is optional on the page, so the dialog loads the boxes again.
		getEvent.mockResolvedValue({ data: { checkboxes: [RULES, { ...PHOTOS, required: true }] } });
		const { user } = renderSidebar();
		await chooseYes(user);
		await user.click(box(/house rules/));
		await confirm(user);

		await waitFor(() => expect(box(/photos/)).toHaveAttribute('aria-invalid', 'true'));
		expect(attending()).toBeNull();
	});

	it.each([
		['no answer', undefined],
		['"maybe"', 'maybe' as const]
	])('loads unknown boxes into the dialog, from %s', async (_case, status) => {
		rsvp.mockResolvedValueOnce(refused('checkbox_required', ['rules']));
		getEvent.mockResolvedValue({ data: { checkboxes: [RULES] } });
		const { user } = renderSidebar({ boxes: [], status });
		await chooseYes(user);
		await user.type(noteField(), 'keep me');
		await confirm(user);

		expect(await screen.findByText(/checkboxes were updated/i)).toHaveAttribute('role', 'alert');
		expect(box(/house rules/)).toHaveAttribute('aria-invalid', 'true');
		expect(noteField()).toHaveValue('keep me');
		expect(attending()).toBeNull();
	});

	it('waits for the answer, shows it, and sends only once', async () => {
		const answer = holdRequest();
		const { user, event } = renderSidebar({ boxes: [], notes: false });
		await chooseYes(user);

		await waitFor(() => expect(yesButton()).toBeDisabled());
		expect(yesButton().closest('[aria-busy="true"]')).not.toBeNull();
		expect(screen.getByText('Submitting…')).toHaveAttribute('aria-live', 'polite');
		expect(attending()).toBeNull();
		await chooseYes(user);
		expect(rsvp).toHaveBeenCalledOnce();

		answer(ok('yes'));
		expect(await screen.findByText(/you're attending/i)).toBeInTheDocument();
		expect(event.attendee_count).toBe(11);
	});

	it('shows the pending state in the dialog and sends only once', async () => {
		const answer = holdRequest();
		const { user } = renderSidebar({ boxes: [] });
		await chooseYes(user);
		const button = within(dialog()).getByRole('button', { name: /^RSVP Yes$/i });
		await user.dblClick(button);

		await waitFor(() => expect(button).toHaveAttribute('aria-busy', 'true'));
		expect(button).toBeDisabled();
		expect(rsvp).toHaveBeenCalledOnce();
		expect(attending()).toBeNull();

		answer(ok('yes'));
		expect(await screen.findByText(/you're attending/i)).toBeInTheDocument();
		await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
	});

	it('shows another error inside the dialog, once, and keeps the note', async () => {
		rsvp.mockResolvedValueOnce({ error: { detail: 'This event is at capacity.' } });
		rsvp.mockResolvedValueOnce({ error: { detail: 'This event is at capacity.' } });
		const { user } = renderSidebar({ boxes: [] });
		await chooseYes(user);
		await user.type(noteField(), 'keep me');
		await confirm(user);

		expect(await within(dialog()).findByRole('alert')).toHaveTextContent(
			'This event is at capacity.'
		);
		expect(screen.getAllByText('This event is at capacity.')).toHaveLength(1);
		expect(noteField()).toHaveValue('keep me');
		expect(attending()).toBeNull();
		// After the fields, next to the buttons: a long dialog scrolls.
		expect(
			noteField().compareDocumentPosition(within(dialog()).getByRole('alert')) &
				Node.DOCUMENT_POSITION_FOLLOWING
		).toBeTruthy();

		// The next try succeeds.
		await confirm(user);
		expect(await screen.findByText(/you're attending/i)).toBeInTheDocument();
	});

	it('loads the boxes with the invitation token for a repeated "yes" too', async () => {
		rsvp.mockResolvedValueOnce(refused('checkbox_required', ['rules']));
		getEvent.mockResolvedValue({ data: { checkboxes: [RULES] } });
		const { user } = renderSidebar({ boxes: [], notes: false, status: 'yes', token: 'invite-1' });
		await user.click(screen.getByRole('button', { name: /change|manage/i }));
		await chooseYes(user);

		await waitFor(() => expect(getEvent).toHaveBeenCalledTimes(1));
		expect(getEvent.mock.calls[0][0].headers).toMatchObject({ 'X-Event-Token': 'invite-1' });
	});
});

type Answer = 'yes' | 'no' | 'maybe';
const LABELS = { yes: 'Yes', no: 'No', maybe: 'Maybe' } as const;
const answerButton = (answer: Answer) =>
	screen.getByRole('button', { name: new RegExp(`^RSVP ${LABELS[answer]} -`), hidden: true });
const send = (user: User, answer: Answer) =>
	user.click(
		within(dialog()).getByRole('button', { name: new RegExp(`^RSVP ${LABELS[answer]}$`, 'i') })
	);

const CHANGES = [
	['yes', 'no'],
	['yes', 'maybe'],
	['maybe', 'no']
] as const;

const FAILURES = [
	[
		'a refusal',
		{ data: undefined, error: { detail: 'This event is at capacity.' } },
		'This event is at capacity.'
	],
	['no answer', { data: undefined, error: {}, response: undefined }, m['eventRSVP.submitFailed']()]
] as const;

describe('EventActionSidebar: a change of an answer waits for the server (#1612)', () => {
	const potluck = vi.fn();

	beforeEach(async () => {
		vi.clearAllMocks();
		rsvp.mockImplementation(({ path }) => Promise.resolve(ok(path.answer)));
		potluck.mockImplementation(() => Promise.resolve(new Response('[]')));
		vi.stubGlobal('fetch', potluck);
		await new Promise((resolve) => setTimeout(resolve, 30));
		document.body.style.pointerEvents = '';
	});
	afterEach(() => {
		cleanup();
		vi.unstubAllGlobals();
	});

	async function load(from: 'yes' | 'maybe', notes: boolean) {
		const rendered = renderSidebar({ boxes: [], notes, status: from });
		if (from === 'yes') {
			await rendered.user.click(screen.getByRole('button', { name: /change rsvp/i }));
		}
		return rendered;
	}

	function expectCurrent(answer: Answer) {
		expect(answerButton(answer)).toHaveAttribute('aria-pressed', 'true');
		if (answer === 'yes') expect(attending()).not.toBeNull();
		else expect(attending()).toBeNull();
	}

	describe.each(CHANGES)('from "%s" to "%s"', (from, to) => {
		it.each(FAILURES)('keeps the dialog and the note after %s', async (_case, failure, text) => {
			rsvp.mockImplementation(() => Promise.resolve(failure));
			const { user, event } = await load(from, true);
			await user.click(answerButton(to));
			await waitFor(() => expect(dialog()).toBeInTheDocument());
			await user.type(noteField(), 'keep me');
			await send(user, to);

			expect(await within(dialog()).findByRole('alert')).toHaveTextContent(text);
			expect(screen.getAllByText(text)).toHaveLength(1);
			expect(noteField()).toHaveValue('keep me');
			expectCurrent(from);
			expect(event.attendee_count).toBe(10);
		});

		it.each(FAILURES)(
			'shows the error box after %s, without notes',
			async (_case, failure, text) => {
				rsvp.mockImplementation(() => Promise.resolve(failure));
				const { user, event } = await load(from, false);
				await user.click(answerButton(to));

				expect(await screen.findByRole('alert')).toHaveTextContent(text);
				expect(screen.queryByRole('dialog')).toBeNull();
				expectCurrent(from);
				expect(event.attendee_count).toBe(10);
			}
		);

		it('sends only once while the request runs, and then shows the answer', async () => {
			const answer = holdRequest();
			const { user, event } = await load(from, false);
			await user.click(answerButton(to));
			await waitFor(() => expect(answerButton(to)).toBeDisabled());
			await user.click(answerButton(to));
			await user.click(answerButton(to === 'no' ? 'maybe' : 'no'));
			expect(rsvp).toHaveBeenCalledOnce();
			expect(event.attendee_count).toBe(10);

			answer(ok(to));
			// From "yes" the sidebar mounts a new RSVP block. From "maybe" the same one stays.
			if (from === 'yes') {
				await waitFor(() => expect(answerButton(to)).toHaveAttribute('aria-pressed', 'true'));
			} else {
				const text = m['eventRSVP.notAttending']({ eventName: 'Test Event' });
				expect(await screen.findByText(text)).toBeInTheDocument();
			}
			expect(attending()).toBeNull();
			expect(event.attendee_count).toBe(from === 'yes' ? 9 : 10);
		});

		it('keeps the dialog open while the request runs, and sends only once', async () => {
			const answer = holdRequest();
			const { user, event } = await load(from, true);
			await user.click(answerButton(to));
			await waitFor(() => expect(dialog()).toBeInTheDocument());
			const button = within(dialog()).getByRole('button', {
				name: new RegExp(`^RSVP ${LABELS[to]}$`, 'i')
			});
			await user.dblClick(button);
			await waitFor(() => expect(button).toHaveAttribute('aria-busy', 'true'));
			await user.click(answerButton(to === 'no' ? 'maybe' : 'no'));
			expect(rsvp).toHaveBeenCalledOnce();
			// A closing dialog stays in the DOM for a moment: check that it is open.
			expect(dialog()).toHaveAttribute('data-state', 'open');

			answer(ok(to));
			await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
			expect(attending()).toBeNull();
			expect(event.attendee_count).toBe(from === 'yes' ? 9 : 10);
		});
	});

	it('sends one request for two fast clicks while the potluck check runs', async () => {
		const checks: ((response: Response) => void)[] = [];
		potluck.mockImplementation(() => new Promise<Response>((resolve) => checks.push(resolve)));
		const { user } = await load('yes', false);
		await user.click(answerButton('no'));
		await user.click(answerButton('maybe'));
		expect(potluck).toHaveBeenCalledOnce();

		checks.forEach((resolve) => resolve(new Response('[]')));
		await waitFor(() => expect(rsvp).toHaveBeenCalledOnce());
		expect(rsvp.mock.calls[0][0].path.answer).toBe('no');
	});
});
