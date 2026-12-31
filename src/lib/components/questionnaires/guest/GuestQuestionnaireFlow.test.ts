import { recordLiveTexts } from '$lib/test-utils/live-region';
import { render, screen, within, waitFor, fireEvent } from '@testing-library/svelte';
import { userEvent, type UserEvent } from '@testing-library/user-event';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { goto, invalidateAll } from '$app/navigation';
import GuestQuestionnaireFlow from './GuestQuestionnaireFlow.svelte';
import type { QuestionnaireSchema } from '$lib/api/generated/types.gen';
import type { GuestFlowEvent } from './guest-flow.svelte';

const submitMock = vi.hoisted(() => vi.fn());
vi.mock('$lib/api/client', () => ({
	eventpublicguestquestionnaireSubmitGuestQuestionnaires: submitMock
}));
vi.mock('$app/navigation', () => ({ goto: vi.fn(), invalidateAll: vi.fn() }));
vi.mock('$app/state', () => ({
	page: {
		get url() {
			return new URL('http://localhost/events/acme/party/questionnaire/q-2?et=tok');
		}
	}
}));

const DRAFT_KEY = 'revel:guest-questionnaire-draft:ev-1';

function questionnaire(id: string, name: string, question: string): QuestionnaireSchema {
	return {
		id,
		name,
		description: `About ${name}`,
		evaluation_mode: 'manual',
		multiple_choice_questions: [],
		free_text_questions: [{ id: `${id}-t`, question, is_mandatory: true, order: 1 }],
		file_upload_questions: []
	};
}

const FIRST = questionnaire('q-1', 'Membership', 'Why us?');
const SECOND = questionnaire('q-2', 'Safety', 'Which rules?');
const EVENT: GuestFlowEvent = {
	id: 'ev-1',
	name: 'Party',
	slug: 'party',
	requires_ticket: true,
	require_ticket_names: false,
	organization: { slug: 'acme' }
};

const draftJson = (savedAt: number): string =>
	JSON.stringify({
		version: 1,
		savedAt,
		step: 0,
		skipped: [],
		answers: { 'q-1': { multipleChoice: {}, freeText: { 'q-1-t': 'Old' } } }
	});

const OK = { data: { message: 'x' }, response: { status: 200 } };
const refused = (status: number, error: unknown) => ({ error, response: { status } });

interface Overrides {
	event?: GuestFlowEvent;
	questionnaires?: QuestionnaireSchema[];
	eventToken?: string | null;
	turnstileSiteKey?: string | null;
}

function renderFlow(overrides: Overrides = {}) {
	const props = {
		event: EVENT,
		questionnaires: [FIRST, SECOND],
		eventToken: null,
		turnstileSiteKey: null,
		...overrides
	};
	return { ...render(GuestQuestionnaireFlow, { props }), props };
}

const button = (name: string) => screen.getByRole('button', { name });
const heading = (name: RegExp | string) => screen.getByRole('heading', { level: 2, name });
const answerBox = () => screen.getByRole('textbox', { name: /Why us|Which rules/ });
const email = () => screen.getByLabelText('Email address');
const stored = () => window.sessionStorage.getItem(DRAFT_KEY);

async function answer(user: UserEvent, text: string): Promise<void> {
	await user.type(answerBox(), text);
	await user.click(button('Next'));
}

/** Both questionnaires answered, on the contact step with a valid email. */
async function toContact(user: UserEvent, address = 'ann@example.com'): Promise<void> {
	await answer(user, 'Because');
	await answer(user, 'All of them');
	await user.type(email(), address);
}

const send = (user: UserEvent) => user.click(button('Send my answers'));
const body = () => submitMock.mock.calls[0][0].body;

beforeEach(() => {
	window.sessionStorage.clear();
	submitMock.mockReset();
	submitMock.mockResolvedValue(OK);
	vi.mocked(goto).mockReset();
	vi.mocked(invalidateAll).mockReset();
});

describe('steps', () => {
	it('starts at the first questionnaire and does not move the focus', async () => {
		renderFlow();
		await new Promise((resolve) => setTimeout(resolve, 0));
		expect(heading(/Questionnaire 1 of 2\s*Membership/)).not.toHaveFocus();
		expect(screen.getByText('About Membership')).toBeInTheDocument();
	});

	it('has no counter and no way to leave out with one questionnaire', () => {
		renderFlow({ questionnaires: [FIRST] });
		expect(heading('Membership')).toBeInTheDocument();
		expect(screen.queryByText(/Questionnaire 1 of/)).toBeNull();
		expect(screen.queryByRole('button', { name: 'I have already answered this one' })).toBeNull();
	});

	it('focuses and scrolls to the heading after each step change, and keeps the answers', async () => {
		const scroll = vi.fn();
		Element.prototype.scrollIntoView = scroll;
		const user = userEvent.setup();
		renderFlow();
		await answer(user, 'Because');
		await waitFor(() => expect(heading(/Safety/)).toHaveFocus());
		expect(scroll).toHaveBeenCalled();
		await user.click(button('Back'));
		await waitFor(() => expect(heading(/Membership/)).toHaveFocus());
		expect(answerBox()).toHaveValue('Because');
		await user.click(button('Next'));
		await answer(user, 'All');
		await waitFor(() => expect(heading('Your contact details')).toHaveFocus());
		Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
	});

	it('goes to the event page with "back" on the first step', async () => {
		const user = userEvent.setup();
		renderFlow();
		await user.click(button('Back'));
		expect(goto).toHaveBeenCalledWith('/events/acme/party');
	});

	it('lists the missing answers and stays on the step', async () => {
		const user = userEvent.setup();
		renderFlow();
		await user.click(button('Next'));
		const title = await screen.findByRole('heading', { name: 'Some answers are missing' });
		await waitFor(() => expect(title).toHaveFocus());
		expect(screen.getByRole('link', { name: 'Why us?' })).toBeInTheDocument();
		expect(heading(/Membership/)).toBeInTheDocument();
	});
});

describe('sending', () => {
	it('sends two questionnaires in one request with only the allowed fields', async () => {
		const user = userEvent.setup();
		renderFlow();
		await toContact(user);
		await send(user);
		expect(submitMock).toHaveBeenCalledTimes(1);
		expect(submitMock.mock.calls[0][0]).toEqual({
			path: { event_id: 'ev-1' },
			body: {
				email: 'ann@example.com',
				submissions: ['q-1', 'q-2'].map((id, index) => ({
					questionnaire_id: id,
					multiple_choice_answers: [],
					free_text_answers: [{ question_id: `${id}-t`, answer: ['Because', 'All of them'][index] }]
				}))
			}
		});
	});

	it('sends names, pronouns and the event token when they apply', async () => {
		const user = userEvent.setup();
		renderFlow({
			event: { ...EVENT, requires_ticket: false },
			questionnaires: [FIRST],
			eventToken: 'tok-9'
		});
		await answer(user, 'Because');
		await user.type(email(), 'ann@example.com');
		await user.type(screen.getByLabelText('First name'), 'Ann');
		await user.type(screen.getByLabelText('Last name'), 'Lee');
		await user.selectOptions(screen.getByLabelText('Pronouns (optional)'), 'custom');
		await user.type(screen.getByLabelText('Pronouns (optional)'), ' they ');
		await send(user);
		expect(submitMock.mock.calls[0][0].headers).toEqual({ 'X-Event-Token': 'tok-9' });
		expect(body()).toMatchObject({ first_name: 'Ann', last_name: 'Lee', pronouns: 'they' });
	});

	it('sends the names without the spaces around them', async () => {
		const user = userEvent.setup();
		renderFlow({ event: { ...EVENT, requires_ticket: false }, questionnaires: [FIRST] });
		await answer(user, 'Because');
		await user.type(email(), 'ann@example.com');
		await user.type(screen.getByLabelText('First name'), ' Ann ');
		await user.type(screen.getByLabelText('Last name'), ' De Luca ');
		await send(user);
		expect(body()).toMatchObject({ first_name: 'Ann', last_name: 'De Luca' });
	});

	it.each([
		['First name', ' ', 'Lee', 'First name is required'],
		['Last name', 'Ann', ' ', 'Last name is required'],
		['First name', ' ', ' ', 'First name is required']
	])('refuses a %s of spaces only (%j, %j)', async (label, first, last, error) => {
		const user = userEvent.setup();
		renderFlow({ event: { ...EVENT, requires_ticket: false }, questionnaires: [FIRST] });
		await answer(user, 'Because');
		await user.type(email(), 'ann@example.com');
		await user.type(screen.getByLabelText('First name'), first);
		await user.type(screen.getByLabelText('Last name'), last);
		await send(user);
		expect(submitMock).not.toHaveBeenCalled();
		expect(screen.getByRole('alert')).toHaveTextContent(error);
		await waitFor(() => expect(screen.getByLabelText(label)).toHaveFocus());
	});

	it('leaves a questionnaire out and takes it back', async () => {
		const user = userEvent.setup();
		renderFlow();
		await user.click(button('I have already answered this one'));
		await waitFor(() => expect(heading(/Safety/)).toHaveFocus());
		await user.click(button('Back'));
		expect(screen.getByText(/You skip this questionnaire/)).toBeInTheDocument();
		expect(screen.queryByRole('textbox')).toBeNull();
		await user.click(button('Next'));
		await answer(user, 'All');
		await user.type(email(), 'ann@example.com');
		await send(user);
		expect(body().submissions.map((s: { questionnaire_id: string }) => s.questionnaire_id)).toEqual(
			['q-2']
		);
	});

	it('shows the form again with "answer it now"', async () => {
		const user = userEvent.setup();
		renderFlow();
		await user.click(button('I have already answered this one'));
		await user.click(button('Back'));
		await user.click(button('Answer it now'));
		expect(answerBox()).toBeInTheDocument();
		await waitFor(() => expect(heading(/Membership/)).toHaveFocus());
	});

	it('sends nothing when all were left out', async () => {
		const user = userEvent.setup();
		renderFlow();
		await user.click(button('I have already answered this one'));
		await user.click(button('I have already answered this one'));
		expect(screen.getByRole('alert')).toHaveTextContent('Answer at least one questionnaire');
		await user.type(email(), 'ann@example.com');
		await send(user);
		expect(submitMock).not.toHaveBeenCalled();
	});

	it('reports a wrong email or a missing name and focuses the field', async () => {
		const user = userEvent.setup();
		renderFlow({ event: { ...EVENT, require_ticket_names: true }, questionnaires: [FIRST] });
		await answer(user, 'Because');
		await user.type(email(), 'nope');
		await send(user);
		expect(screen.getByRole('alert')).toHaveTextContent('Please enter a valid email address');
		await waitFor(() => expect(email()).toHaveFocus());
		expect(email()).toHaveAttribute('aria-invalid', 'true');
		expect(email()).toHaveClass('border-destructive');
		expect(email()).toHaveAccessibleDescription(/Please enter a valid email address/);
		expect(email().getAttribute('aria-describedby')).toContain('guest-questionnaire-email-hint');

		await user.clear(email());
		await user.type(email(), 'ann@example.com');
		await send(user);
		const first = screen.getByLabelText('First name');
		expect(screen.getByRole('alert')).toHaveTextContent('First name is required');
		expect(first).toHaveAccessibleDescription(/First name is required/);
		expect(first).toHaveClass('border-destructive');
		await user.type(first, 'Ann');
		await send(user);
		expect(screen.getByRole('alert')).toHaveTextContent('Last name is required');
		const last = screen.getByLabelText('Last name');
		await waitFor(() => expect(last).toHaveFocus());
		expect(last).toHaveAttribute('aria-invalid', 'true');
		expect(last).toHaveAccessibleDescription(/Last name is required/);
		expect(last).toHaveClass('border-destructive');
		expect(email()).not.toHaveAttribute('aria-invalid');
		expect(submitMock).not.toHaveBeenCalled();
	});

	it.each([{ message: 'one' }, { message: 'two', secret: 'hidden-body' }])(
		'shows the same screen for every 200 body (%o)',
		async (data) => {
			submitMock.mockResolvedValue({ data, response: { status: 200 } });
			const user = userEvent.setup();
			const { container } = renderFlow();
			await toContact(user);
			await send(user);
			const title = await screen.findByRole('heading', { name: 'Check your email' });
			await waitFor(() => expect(title.parentElement?.parentElement).toHaveFocus());
			expect(container.textContent?.replace(/\s+/g, ' ').trim()).toBe(
				'Check your email If your answers can be sent, you get an email at ann@example.com. Click the link in it within 24 hours to send them to the organizers. No email? Look in your spam folder, too. Back to the event'
			);
			expect(screen.getByRole('link', { name: 'Back to the event' })).toHaveAttribute(
				'href',
				'/events/acme/party'
			);
		}
	);
});

describe('refusals', () => {
	async function sendWith(result: unknown, overrides: Overrides = {}) {
		submitMock.mockResolvedValue(result);
		const user = userEvent.setup();
		const view = renderFlow(overrides);
		await toContact(user);
		await send(user);
		return { user, ...view };
	}

	/** The answers and the address are still there. */
	async function expectKept(user: UserEvent): Promise<void> {
		expect(email()).toHaveValue('ann@example.com');
		await user.click(button('Back'));
		expect(answerBox()).toHaveValue('All of them');
	}

	it.each([
		['guest_questionnaires_closed', 'This event is not taking answers right now'],
		['guest_questionnaires_deadline_passed', 'The time to answer has ended']
	])('shows the notice for %s and keeps the draft', async (code, title) => {
		await sendWith(refused(400, { code, detail: 'Nein' }));
		expect(await screen.findByRole('heading', { name: title })).toBeInTheDocument();
		expect(stored()).toContain('All of them');
	});

	it('goes back to the refused questionnaire and shows the reason', async () => {
		await sendWith(
			refused(400, {
				code: 'guest_questionnaire_refused',
				questionnaire_id: 'q-1',
				detail: 'Not twice.'
			})
		);
		await waitFor(() => expect(heading(/Membership/)).toHaveFocus());
		expect(screen.getByRole('alert')).toHaveTextContent('Not twice.');
		expect(answerBox()).toHaveValue('Because');
	});

	it('offers a login for an address with an account', async () => {
		const { user } = await sendWith(
			refused(400, { code: 'guest_account_exists', detail: 'Konto' })
		);
		const alert = screen.getByRole('alert');
		expect(alert).toHaveTextContent('This email address belongs to an account.');
		expect(within(alert).getByRole('link', { name: 'Log in' })).toHaveAttribute(
			'href',
			`/login?returnUrl=${encodeURIComponent('/events/acme/party/questionnaire/q-2?et=tok')}&email=ann%40example.com`
		);
		expect(stored()).toContain('All of them');
		await expectKept(user);
	});

	it.each([
		['429', refused(429, { detail: 'slow down' }), 'Too many attempts.'],
		['an unknown code', refused(400, { code: 'new_one', detail: 'Server text.' }), 'Server text.'],
		['no readable body', refused(500, {}), 'Your answers were not sent.'],
		['a network error', { error: new TypeError('fetch failed') }, 'Your answers were not sent.']
	])('keeps everything after %s', async (_name, result, text) => {
		const { user } = await sendWith(result);
		expect(screen.getByRole('alert')).toHaveTextContent(text);
		await expectKept(user);
	});

	it('copes with a request that throws', async () => {
		submitMock.mockRejectedValue(new TypeError('offline'));
		const user = userEvent.setup();
		renderFlow();
		await toContact(user);
		await send(user);
		expect(screen.getByRole('alert')).toHaveTextContent('Your answers were not sent.');
		expect(button('Send my answers')).toBeEnabled();
	});

	it('loads the page again after a 400 without a site key, and keeps the input', async () => {
		const { rerender, props, user } = await sendWith(refused(400, { detail: 'Bot check.' }));
		expect(invalidateAll).toHaveBeenCalledTimes(1);
		await rerender({ ...props, questionnaires: [{ ...FIRST }, { ...SECOND }] });
		await expectKept(user);
	});

	it('does not load the page again for other statuses', async () => {
		await sendWith(refused(422, { detail: 'No.' }));
		expect(invalidateAll).not.toHaveBeenCalled();
	});
});

describe('bot check', () => {
	const api = { render: vi.fn(), reset: vi.fn(), remove: vi.fn() };
	let solve: (token: string) => void;

	beforeEach(() => {
		api.reset.mockReset();
		api.render.mockReset();
		api.render.mockImplementation((_el: HTMLElement, opts: { callback: (t: string) => void }) => {
			solve = opts.callback;
			return 'widget';
		});
		window.turnstile = api;
	});
	afterEach(() => {
		delete window.turnstile;
	});

	it('waits for the token, sends it and resets the widget after an error', async () => {
		submitMock.mockResolvedValue(refused(400, { detail: 'No.' }));
		const user = userEvent.setup();
		renderFlow({ questionnaires: [FIRST], turnstileSiteKey: 'key' });
		await answer(user, 'Because');
		await user.type(email(), 'ann@example.com');
		expect(button('Send my answers')).toBeDisabled();
		await waitFor(() => expect(api.render).toHaveBeenCalled());
		solve('token-1');
		await waitFor(() => expect(button('Send my answers')).toBeEnabled());
		await send(user);
		expect(body().turnstile_token).toBe('token-1');
		expect(api.reset).toHaveBeenCalledTimes(1);
		expect(button('Send my answers')).toBeDisabled();
		expect(invalidateAll).not.toHaveBeenCalled();
	});

	it('does not reuse a token after a step change', async () => {
		const user = userEvent.setup();
		renderFlow({ questionnaires: [FIRST], turnstileSiteKey: 'key' });
		await answer(user, 'Because');
		await waitFor(() => expect(api.render).toHaveBeenCalled());
		solve('token-1');
		await user.click(button('Back'));
		await user.click(button('Next'));
		expect(button('Send my answers')).toBeDisabled();
	});
});

describe('draft and login link', () => {
	it('restores the answers and the step after a reload, but no contact data', async () => {
		const user = userEvent.setup();
		const first = renderFlow();
		await toContact(user);
		first.unmount();
		expect(stored()).not.toContain('ann@example.com');

		renderFlow();
		await waitFor(() =>
			expect(screen.getByRole('status')).toHaveTextContent(
				'We filled in the answers that you gave before in this tab.'
			)
		);
		expect(heading('Your contact details')).not.toHaveFocus();
		expect(screen.getByText(/does not keep your contact details/)).toBeInTheDocument();
		expect(email()).toHaveValue('');
		await user.click(button('Back'));
		expect(answerBox()).toHaveValue('All of them');
	});

	it('does not jump over an answer that is missing now', async () => {
		window.sessionStorage.setItem(
			DRAFT_KEY,
			JSON.stringify({
				version: 1,
				savedAt: Date.now(),
				step: 2,
				skipped: [],
				answers: { 'q-1': { multipleChoice: {}, freeText: { 'q-1-t': 'Old' } } }
			})
		);
		renderFlow();
		await waitFor(() => expect(heading(/Safety/)).toBeInTheDocument());
		expect(screen.queryByText(/does not keep your contact details/)).toBeNull();
	});

	it('saves while the person types, and on pagehide', async () => {
		const user = userEvent.setup();
		renderFlow();
		await user.type(answerBox(), 'Typed');
		await waitFor(() => expect(stored()).toContain('Typed'), { timeout: 1500 });
		await user.type(answerBox(), ' more');
		await fireEvent(window, new Event('pagehide'));
		expect(stored()).toContain('Typed more');
	});

	it('saves at once on a step change and when the tab is hidden', async () => {
		const user = userEvent.setup();
		renderFlow();
		await answer(user, 'First');
		expect(stored()).toContain('First');
		await user.type(answerBox(), 'Hidden');
		const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
		await fireEvent(document, new Event('visibilitychange'));
		expect(stored()).toContain('Hidden');
		visibility.mockRestore();
	});

	it('never stores the contact data', async () => {
		const user = userEvent.setup();
		renderFlow({ event: { ...EVENT, requires_ticket: false }, questionnaires: [FIRST] });
		await answer(user, 'Because');
		await user.type(email(), 'ann@example.com');
		await user.type(screen.getByLabelText('First name'), 'Annabel');
		await fireEvent(window, new Event('pagehide'));
		expect(stored()).toContain('Because');
		expect(JSON.stringify(window.sessionStorage)).not.toMatch(/ann@example|Annabel/);
	});

	it('removes the draft after success, also when a save was pending', async () => {
		let finish: (value: unknown) => void = vi.fn();
		submitMock.mockReturnValue(new Promise((resolve) => (finish = resolve)));
		const user = userEvent.setup();
		const view = renderFlow();
		await toContact(user);
		await send(user);
		finish(OK);
		await screen.findByRole('heading', { name: 'Check your email' });
		await new Promise((resolve) => setTimeout(resolve, 600));
		await fireEvent(window, new Event('pagehide'));
		view.unmount();
		expect(stored()).toBeNull();
	});

	it('discards the draft and the answers and goes to step 1', async () => {
		const user = userEvent.setup();
		const first = renderFlow();
		await answer(user, 'Because');
		first.unmount();
		renderFlow();
		await user.click(await screen.findByRole('button', { name: 'Remove these answers' }));
		await waitFor(() => expect(heading(/Membership/)).toHaveFocus());
		expect(answerBox()).toHaveValue('');
		expect(screen.getByRole('status')).toHaveTextContent(/^$/);
		await new Promise((resolve) => setTimeout(resolve, 600));
		expect(stored()).toBeNull();
	});

	it('links the login to the current page until answers exist elsewhere', async () => {
		const user = userEvent.setup();
		renderFlow();
		const link = () => screen.getByRole('link', { name: 'Log in' });
		const to = (id: string) =>
			`/login?returnUrl=${encodeURIComponent(`/events/acme/party/questionnaire/${id}?et=tok`)}`;
		expect(link()).toHaveAttribute('href', to('q-2'));
		await answer(user, 'Because');
		expect(link()).toHaveAttribute('href', to('q-1'));
		// With answers to both, the questionnaire of the URL wins.
		await answer(user, 'All');
		expect(link()).toHaveAttribute('href', to('q-2'));
	});
});

describe('accessibility', () => {
	it('moves the focus to the problem after a failed send', async () => {
		submitMock.mockResolvedValue(refused(500, {}));
		const user = userEvent.setup();
		renderFlow({ questionnaires: [FIRST] });
		await answer(user, 'Because');
		await user.type(email(), 'ann@example.com');
		await send(user);
		await waitFor(() => expect(screen.getByRole('alert').parentElement).toHaveFocus());
		expect(screen.getByRole('alert').parentElement).toHaveAttribute('tabindex', '-1');
	});

	it('has the empty live region before the draft text, also without a draft', () => {
		renderFlow();
		expect(screen.getByRole('status')).toHaveTextContent(/^$/);
		expect(screen.getByRole('status')).toHaveClass('sr-only');
	});

	it('announces a restored draft in the region that was there before', async () => {
		window.sessionStorage.setItem(DRAFT_KEY, draftJson(Date.now()));
		const liveTexts = recordLiveTexts();
		renderFlow();
		const region = screen.getByRole('status');
		expect(liveTexts()).toContainEqual(expect.stringContaining('We filled in the answers'));
		expect(screen.getAllByRole('status')).toEqual([region]);
		expect(region).toHaveClass('sr-only');
	});

	it('puts the sections one level under the step heading', async () => {
		const user = userEvent.setup();
		renderFlow({
			questionnaires: [
				{
					...FIRST,
					free_text_questions: [],
					sections: [
						{
							id: 's-1',
							name: 'About you',
							order: 1,
							multiple_choice_questions: [
								{
									id: 'm',
									question: 'More?',
									is_mandatory: true,
									order: 1,
									allow_multiple_answers: false,
									options: [{ id: 'yes', option: 'Yes', order: 1 }]
								}
							]
						},
						{ id: 's-2', name: 'Details', order: 2, depends_on_option_id: 'yes' }
					]
				}
			]
		});
		expect(screen.getByRole('heading', { level: 3, name: 'About you' })).toBeInTheDocument();
		await user.click(button('Next'));
		expect(
			await screen.findByRole('heading', { level: 3, name: 'Some answers are missing' })
		).toBeInTheDocument();
		await user.click(screen.getByRole('checkbox', { name: 'Yes' }));
		expect(screen.getByRole('heading', { level: 4, name: 'Details' })).toBeInTheDocument();
	});
});

describe('draft age', () => {
	const HOUR = 60 * 60 * 1000;
	const START = new Date('2026-05-01T10:00:00Z').getTime();

	beforeEach(() => {
		vi.useFakeTimers({ toFake: ['Date'] });
		vi.setSystemTime(START);
	});
	afterEach(() => {
		vi.useRealTimers();
	});

	it('does not save again 24 hours after the first save, and keeps the screen', async () => {
		const user = userEvent.setup();
		renderFlow();
		await user.type(answerBox(), 'Typed');
		await fireEvent(window, new Event('pagehide'));
		expect(stored()).toContain('Typed');
		vi.setSystemTime(START + 25 * HOUR);
		await fireEvent(window, new Event('pagehide'));
		expect(stored()).toBeNull();
		await fireEvent(window, new Event('pagehide'));
		expect(stored()).toBeNull();
		expect(answerBox()).toHaveValue('Typed');
	});

	it('counts from the first save of a restored draft', async () => {
		window.sessionStorage.setItem(DRAFT_KEY, draftJson(START - 23 * HOUR));
		renderFlow();
		await waitFor(() => expect(answerBox()).toHaveValue('Old'));
		vi.setSystemTime(START + 2 * HOUR);
		await fireEvent(window, new Event('pagehide'));
		expect(stored()).toBeNull();
		expect(answerBox()).toHaveValue('Old');
	});

	it('starts a new 24 hours when all answers were removed and others are typed', async () => {
		const user = userEvent.setup();
		renderFlow();
		await user.type(answerBox(), 'a');
		await fireEvent(window, new Event('pagehide'));
		await user.clear(answerBox());
		await fireEvent(window, new Event('pagehide'));
		expect(stored()).toBeNull();
		vi.setSystemTime(START + 25 * HOUR);
		await user.type(answerBox(), 'b');
		await fireEvent(window, new Event('pagehide'));
		expect(JSON.parse(stored() ?? '{}').savedAt).toBe(START + 25 * HOUR);
	});

	it('starts a new 24 hours after "remove these answers"', async () => {
		window.sessionStorage.setItem(DRAFT_KEY, draftJson(START - 23 * HOUR));
		const user = userEvent.setup();
		renderFlow();
		await user.click(await screen.findByRole('button', { name: 'Remove these answers' }));
		vi.setSystemTime(START + 2 * HOUR);
		await user.type(answerBox(), 'New');
		await fireEvent(window, new Event('pagehide'));
		expect(stored()).toContain('New');
	});
});
