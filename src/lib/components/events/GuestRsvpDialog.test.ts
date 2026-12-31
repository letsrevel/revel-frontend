import { render, screen, waitFor, fireEvent } from '@testing-library/svelte';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
const invalidateAll = vi.hoisted(() => vi.fn());
vi.mock('$app/navigation', () => ({ invalidateAll }));
import GuestRsvpDialog from './GuestRsvpDialog.svelte';
import * as m from '$lib/paraglide/messages.js';

const eventpublicguestGuestRsvp = vi.hoisted(() => vi.fn());
vi.mock('$lib/api/generated/sdk.gen', () => ({
	eventpublicguestGuestRsvp
}));

vi.mock('$lib/stores/auth.svelte', () => ({
	authStore: { isAuthenticated: false, accessToken: null }
}));

// fireEvent rather than userEvent: bits-ui's dialog scroll lock leaves body
// pointer-events toggling on its own timers, which makes userEvent's pointer
// simulation flaky for the second dialog rendered in one file. fireEvent
// drives bind:value and form submission deterministically.
async function fillAndSubmit(): Promise<void> {
	await fireEvent.input(screen.getByLabelText(/email address/i), {
		target: { value: 'guest@example.com' }
	});
	await fireEvent.input(screen.getByLabelText(/first name/i), { target: { value: 'Guest' } });
	await fireEvent.input(screen.getByLabelText(/last name/i), { target: { value: 'Example' } });
	await fireEvent.click(screen.getByRole('button', { name: /submit rsvp/i }));
}

function renderDialog(props: Record<string, unknown> = {}): void {
	render(GuestRsvpDialog, {
		props: {
			open: true,
			eventId: 'event-1',
			onClose: vi.fn(),
			...props
		}
	});
}

// Backend #923: the guest RSVP endpoint claims an invitation-link token sent
// via X-Event-Token before eligibility checks run. The dialog must forward the
// token the event page was loaded with.
describe('GuestRsvpDialog — invitation-link token header', () => {
	beforeEach(async () => {
		vi.clearAllMocks();
		eventpublicguestGuestRsvp.mockResolvedValue({
			data: { message: 'Check your email' },
			error: undefined,
			response: { ok: true, status: 200 }
		});
		// bits-ui restores body state on a ~24ms timer after a dialog unmounts;
		// let the previous test's teardown finish before rendering a new dialog,
		// then clear the scroll lock it left behind (same trick as
		// MembershipCta.test.ts / vitest.setup.ts).
		await new Promise((resolve) => setTimeout(resolve, 30));
		document.body.style.pointerEvents = '';
	});

	it('sends X-Event-Token when an event token is present', async () => {
		renderDialog({ eventToken: 'tok-123' });
		await fillAndSubmit();

		await waitFor(() => {
			expect(eventpublicguestGuestRsvp).toHaveBeenCalledWith(
				expect.objectContaining({
					headers: { 'X-Event-Token': 'tok-123' }
				})
			);
		});
	});

	it('sends no X-Event-Token header without a token', async () => {
		renderDialog();
		await fillAndSubmit();

		await waitFor(() => {
			expect(eventpublicguestGuestRsvp).toHaveBeenCalled();
		});
		const options = eventpublicguestGuestRsvp.mock.calls[0][0];
		expect(options.headers ?? {}).not.toHaveProperty('X-Event-Token');
	});
});

describe('GuestRsvpDialog — confirmation text', () => {
	beforeEach(async () => {
		vi.clearAllMocks();
		eventpublicguestGuestRsvp.mockResolvedValue({
			data: { message: 'ok' },
			error: undefined,
			response: { ok: true, status: 200 }
		});
		await new Promise((resolve) => setTimeout(resolve, 30));
		document.body.style.pointerEvents = '';
	});

	it.each([
		['yes', /we've sent a confirmation link to guest@example\.com/i],
		['no', /if your answer can be saved, you'll get an email at guest@example\.com/i],
		['maybe', /if your answer can be saved, you'll get an email at guest@example\.com/i]
	])('after "%s"', async (answer, text) => {
		renderDialog();
		await fireEvent.click(document.getElementById(`rsvp-${answer}`) as HTMLElement);
		await fillAndSubmit();

		expect(await screen.findByText(text)).toBeInTheDocument();
		expect(eventpublicguestGuestRsvp.mock.calls[0][0].path.answer).toBe(answer);
		if (answer !== 'yes') expect(screen.queryByText(/we've sent/i)).not.toBeInTheDocument();
	});
});

// Backend #952 / issue #912: the guest_account_exists 400 carries a
// machine-readable `code`; the dialog must offer the sign-in affordance (the
// same one the next_step path renders) instead of a bare error line.
describe('GuestRsvpDialog — guest-action error codes', () => {
	beforeEach(async () => {
		vi.clearAllMocks();
		await new Promise((resolve) => setTimeout(resolve, 30));
		document.body.style.pointerEvents = '';
	});

	function mockRsvpError(errorBody: unknown): void {
		eventpublicguestGuestRsvp.mockResolvedValue({
			data: undefined,
			error: errorBody,
			response: { ok: false, status: 400 }
		});
	}

	it('offers sign-in with the entered email prefilled on guest_account_exists', async () => {
		// The detail is deliberately NOT English-shaped: the code, never the
		// text, must drive the affordance (the legacy getLocalizedError path
		// only worked when the backend answered in English).
		mockRsvpError({
			detail: 'Ein Konto mit dieser E-Mail existiert bereits.',
			code: 'guest_account_exists'
		});
		renderDialog();
		await fillAndSubmit();

		await waitFor(() => {
			expect(
				screen.getByText(
					'An account with this email already exists. Please log in to RSVP/purchase tickets.'
				)
			).toBeInTheDocument();
		});
		// The requiresAccount block's own links (the footer "Log in" link is
		// always present, so assert via the create-account link and the login
		// href's returnUrl + prefilled email).
		const createAccount = screen.getByRole('link', { name: 'create an account' });
		expect(createAccount.getAttribute('href')).toContain('returnUrl=');
		const loginLinks = screen
			.getAllByRole('link', { name: 'Log in' })
			.map((link) => link.getAttribute('href'));
		expect(
			loginLinks.some(
				(href) =>
					href?.includes('returnUrl=') &&
					href?.includes(`email=${encodeURIComponent('guest@example.com')}`)
			)
		).toBe(true);
	});

	it('drops the stale account affordance when a retry fails for a different reason', async () => {
		mockRsvpError({
			detail: 'An account with this email already exists.',
			code: 'guest_account_exists'
		});
		renderDialog();
		await fillAndSubmit();
		await waitFor(() => {
			expect(screen.getByRole('link', { name: 'create an account' })).toBeInTheDocument();
		});

		// Retry (say, with a corrected email) that fails differently: the
		// account links no longer apply and must not linger.
		mockRsvpError({ detail: 'This event is at capacity.' });
		await fireEvent.click(screen.getByRole('button', { name: /submit rsvp/i }));
		await waitFor(() => {
			expect(screen.getByText('This event is at capacity.')).toBeInTheDocument();
		});
		expect(screen.queryByRole('link', { name: 'create an account' })).toBeNull();
	});

	it('degrades an unknown guest-action code to the verbatim detail with no account affordance', async () => {
		mockRsvpError({ detail: 'A refusal this client does not know yet.', code: 'guest_new_rule' });
		renderDialog();
		await fillAndSubmit();

		await waitFor(() => {
			expect(screen.getByText('A refusal this client does not know yet.')).toBeInTheDocument();
		});
		expect(screen.queryByRole('link', { name: 'create an account' })).toBeNull();
	});
});

// Cloudflare Turnstile (#1242): the real <Turnstile> component renders against
// a stubbed window.turnstile so we can drive its token callback and observe resets.
describe('GuestRsvpDialog — Turnstile', () => {
	const api = { render: vi.fn(), reset: vi.fn(), remove: vi.fn() };
	let solve: (token: string) => void;

	beforeEach(async () => {
		vi.clearAllMocks();
		api.render.mockImplementation((_el: HTMLElement, opts: { callback: (t: string) => void }) => {
			solve = opts.callback;
			return 'widget-1';
		});
		window.turnstile = api;
		await new Promise((resolve) => setTimeout(resolve, 30));
		document.body.style.pointerEvents = '';
	});

	afterEach(() => {
		delete window.turnstile;
	});

	async function fillFields(): Promise<void> {
		await fireEvent.input(screen.getByLabelText(/email address/i), {
			target: { value: 'guest@example.com' }
		});
		await fireEvent.input(screen.getByLabelText(/first name/i), { target: { value: 'Guest' } });
		await fireEvent.input(screen.getByLabelText(/last name/i), { target: { value: 'Example' } });
	}

	it('disables submit until a token arrives, then sends turnstile_token', async () => {
		eventpublicguestGuestRsvp.mockResolvedValue({
			data: { message: 'ok' },
			error: undefined,
			response: { ok: true, status: 200 }
		});
		renderDialog({ turnstileSiteKey: 'site-key' });
		await fillFields();
		const submit = screen.getByRole('button', { name: /submit rsvp/i });
		await waitFor(() => expect(api.render).toHaveBeenCalled());
		expect(submit).toBeDisabled();

		solve('ts-tok');
		await waitFor(() => expect(submit).toBeEnabled());
		await fireEvent.click(submit);

		await waitFor(() => {
			expect(eventpublicguestGuestRsvp).toHaveBeenCalledWith(
				expect.objectContaining({
					body: expect.objectContaining({ turnstile_token: 'ts-tok' })
				})
			);
		});
	});

	it('resets the widget after a failed submission', async () => {
		eventpublicguestGuestRsvp.mockResolvedValue({
			data: undefined,
			error: { detail: 'Bot verification failed. Please try again.' },
			response: { ok: false, status: 400 }
		});
		renderDialog({ turnstileSiteKey: 'site-key' });
		await fillFields();
		await waitFor(() => expect(api.render).toHaveBeenCalled());
		solve('ts-tok');
		const submit = screen.getByRole('button', { name: /submit rsvp/i });
		await waitFor(() => expect(submit).toBeEnabled());
		await fireEvent.click(submit);

		await waitFor(() => expect(api.reset).toHaveBeenCalledWith('widget-1'));
		// The spent token is cleared, so submit is blocked until the widget re-solves.
		await waitFor(() => expect(submit).toBeDisabled());
	});

	it('re-loads the page on a 400 when it rendered without a site key, but not with one', async () => {
		eventpublicguestGuestRsvp.mockResolvedValue({
			data: undefined,
			error: { detail: 'Bot verification failed. Please try again.' },
			response: { ok: false, status: 400 }
		});
		const { unmount } = render(GuestRsvpDialog, {
			props: { open: true, eventId: 'event-1', onClose: vi.fn(), turnstileSiteKey: null }
		});
		await fillAndSubmit();
		await waitFor(() => expect(invalidateAll).toHaveBeenCalledOnce());
		unmount();
		await new Promise((resolve) => setTimeout(resolve, 30));
		document.body.style.pointerEvents = '';

		invalidateAll.mockClear();
		renderDialog({ turnstileSiteKey: 'site-key' });
		await fillFields();
		await waitFor(() => expect(api.render).toHaveBeenCalled());
		solve('ts-tok');
		const submit = screen.getByRole('button', { name: /submit rsvp/i });
		await waitFor(() => expect(submit).toBeEnabled());
		await fireEvent.click(submit);
		await waitFor(() => expect(api.reset).toHaveBeenCalled());
		expect(invalidateAll).not.toHaveBeenCalled();
	});

	it('renders no widget and sends no token without a site key', async () => {
		eventpublicguestGuestRsvp.mockResolvedValue({
			data: { message: 'ok' },
			error: undefined,
			response: { ok: true, status: 200 }
		});
		renderDialog({ turnstileSiteKey: null });
		await fillAndSubmit();

		expect(screen.queryByTestId('turnstile')).toBeNull();
		await waitFor(() => expect(eventpublicguestGuestRsvp).toHaveBeenCalled());
		expect(eventpublicguestGuestRsvp.mock.calls[0][0].body).not.toHaveProperty('turnstile_token');
	});
});

// #1597: the dialog can be limited to "no" and "maybe" (cancelled or finished
// event, ended invitation link).
describe('GuestRsvpDialog — allowYes=false', () => {
	beforeEach(async () => {
		vi.clearAllMocks();
		eventpublicguestGuestRsvp.mockResolvedValue({
			data: { message: 'ok' },
			error: undefined,
			response: { ok: true, status: 200 }
		});
		await new Promise((resolve) => setTimeout(resolve, 30));
		document.body.style.pointerEvents = '';
	});

	it('has no "yes" radio and says it changes an answer', () => {
		renderDialog({ allowYes: false });

		expect(document.getElementById('rsvp-yes')).toBeNull();
		expect(document.getElementById('rsvp-no')).toHaveAttribute('aria-checked', 'true');
		const dialog = screen.getByRole('dialog');
		expect(dialog).toHaveAccessibleName('Change your answer');
		expect(dialog).toHaveAccessibleDescription(/if you said yes before/i);
	});

	it('submits "no" when the person picks nothing', async () => {
		renderDialog({ allowYes: false });
		await fillAndSubmit();

		await waitFor(() => expect(eventpublicguestGuestRsvp).toHaveBeenCalled());
		expect(eventpublicguestGuestRsvp.mock.calls[0][0].path.answer).toBe('no');
		// The title must not promise an email: the answer may not be saved.
		expect(await screen.findByRole('heading', { name: 'Answer received' })).toBeInTheDocument();
		expect(screen.queryByText('Check your email!')).toBeNull();
	});

	it('starts at "no" again after a reopen', async () => {
		const { rerender } = render(GuestRsvpDialog, {
			props: { open: true, eventId: 'event-1', onClose: vi.fn(), allowYes: false }
		});
		await fireEvent.click(document.getElementById('rsvp-maybe') as HTMLElement);

		await rerender({ open: false });
		await new Promise((resolve) => setTimeout(resolve, 30));
		document.body.style.pointerEvents = '';
		await rerender({ open: true });

		await waitFor(() =>
			expect(document.getElementById('rsvp-no')).toHaveAttribute('aria-checked', 'true')
		);
		await fillAndSubmit();
		await waitFor(() => expect(eventpublicguestGuestRsvp).toHaveBeenCalled());
		expect(eventpublicguestGuestRsvp.mock.calls[0][0].path.answer).toBe('no');
	});

	it('drops a selected "yes" when the event stops taking it', async () => {
		const { rerender } = render(GuestRsvpDialog, {
			props: { open: true, eventId: 'event-1', onClose: vi.fn() }
		});

		await rerender({ allowYes: false });
		await fillAndSubmit();

		await waitFor(() => expect(eventpublicguestGuestRsvp).toHaveBeenCalled());
		expect(eventpublicguestGuestRsvp.mock.calls[0][0].path.answer).toBe('no');
	});

	it.each(['while the request runs', 'after the confirmation'])(
		'confirms the sent "yes" when the event stops taking it %s',
		async (moment) => {
			let respond!: (value: unknown) => void;
			eventpublicguestGuestRsvp.mockReturnValue(new Promise((resolve) => (respond = resolve)));
			const answer = () =>
				respond({ data: { message: 'ok' }, response: { ok: true, status: 200 } });
			const { rerender } = render(GuestRsvpDialog, {
				props: { open: true, eventId: 'event-1', onClose: vi.fn() }
			});
			await fillAndSubmit();
			await waitFor(() => expect(eventpublicguestGuestRsvp).toHaveBeenCalled());

			if (moment === 'after the confirmation') {
				answer();
				await screen.findByRole('heading', { name: 'Check your email!' });
			}
			await rerender({ allowYes: false });
			answer();

			expect(await screen.findByRole('heading', { name: 'Check your email!' })).toBeInTheDocument();
			expect(eventpublicguestGuestRsvp.mock.calls[0][0].path.answer).toBe('yes');
		}
	);

	it('drops the "yes" after a failed request when the event stopped taking it', async () => {
		let respond!: (value: unknown) => void;
		eventpublicguestGuestRsvp.mockReturnValue(new Promise((resolve) => (respond = resolve)));
		const { rerender } = render(GuestRsvpDialog, {
			props: { open: true, eventId: 'event-1', onClose: vi.fn() }
		});
		await fillAndSubmit();
		await rerender({ allowYes: false });
		respond({ error: { detail: 'This event has finished.' }, response: { status: 400 } });

		await screen.findByText('This event has finished.');
		expect(document.getElementById('rsvp-no')).toHaveAttribute('aria-checked', 'true');
	});
});

// An error that appears on the blur moves the form, and the click that caused
// the blur misses its target.
describe('GuestRsvpDialog — errors on blur', () => {
	beforeEach(async () => {
		await new Promise((resolve) => setTimeout(resolve, 30));
		document.body.style.pointerEvents = '';
	});

	it('shows no error when an empty field loses the focus', async () => {
		renderDialog();
		for (const label of [/email address/i, /first name/i, /last name/i]) {
			await fireEvent.blur(screen.getByLabelText(label));
		}

		expect(screen.queryByRole('alert')).not.toBeInTheDocument();
		expect(screen.getByLabelText(/email address/i)).toHaveAccessibleDescription(
			"We'll send your confirmation here"
		);
	});

	it('puts the error of a wrong email in the place of the hint, linked to the field', async () => {
		renderDialog();
		const email = screen.getByLabelText(/email address/i);
		await fireEvent.input(email, { target: { value: 'guest@' } });
		await fireEvent.blur(email);

		expect(email).toHaveAttribute('aria-invalid', 'true');
		expect(email).toHaveAccessibleDescription('Please enter a valid email address');
		expect(screen.queryByText("We'll send your confirmation here")).not.toBeInTheDocument();
	});
});

describe('GuestRsvpDialog — pronouns', () => {
	beforeEach(async () => {
		vi.clearAllMocks();
		eventpublicguestGuestRsvp.mockResolvedValue({
			data: { message: 'ok' },
			response: { ok: true, status: 200 }
		});
		await new Promise((resolve) => setTimeout(resolve, 30));
		document.body.style.pointerEvents = '';
	});

	const select = () =>
		screen.getByRole('combobox', { name: m['guest_attendance.pronouns_label']() });
	const customInput = () =>
		screen.getByRole('textbox', { name: m['guest_attendance.pronouns_label']() });
	const body = () => eventpublicguestGuestRsvp.mock.calls[0][0].body;

	async function typeCustom(text: string): Promise<void> {
		await fireEvent.change(select(), { target: { value: 'custom' } });
		await fireEvent.input(customInput(), { target: { value: text } });
	}

	it.each(['yes', 'no', 'maybe'])('sends a suggestion with "%s"', async (answer) => {
		renderDialog();
		await fireEvent.click(document.getElementById(`rsvp-${answer}`) as HTMLElement);
		expect(select()).toHaveAttribute('id', 'guest-pronouns-select');
		await fireEvent.change(select(), { target: { value: 'she/her' } });
		await fillAndSubmit();

		await waitFor(() => expect(eventpublicguestGuestRsvp).toHaveBeenCalled());
		expect(body().pronouns).toBe('she/her');
	});

	it('sends a custom text trimmed, with its inner space', async () => {
		renderDialog();
		await typeCustom('  they or she  ');
		expect(customInput()).toHaveAttribute('maxlength', '100');
		await fillAndSubmit();

		await waitFor(() => expect(eventpublicguestGuestRsvp).toHaveBeenCalled());
		expect(body().pronouns).toBe('they or she');
	});

	it.each(['', '   '])('sends no key for %j', async (text) => {
		renderDialog();
		await typeCustom(text);
		await fillAndSubmit();

		await waitFor(() => expect(eventpublicguestGuestRsvp).toHaveBeenCalled());
		expect(body()).not.toHaveProperty('pronouns');
	});

	it('forgets them when the dialog closes', async () => {
		const { rerender } = render(GuestRsvpDialog, {
			props: { open: true, eventId: 'event-1', onClose: vi.fn() }
		});
		await fireEvent.change(select(), { target: { value: 'she/her' } });

		await rerender({ open: false });
		await new Promise((resolve) => setTimeout(resolve, 30));
		await rerender({ open: true });

		await waitFor(() => expect(select()).toHaveValue(''));
	});
});

describe('GuestRsvpDialog — note', () => {
	beforeEach(async () => {
		vi.clearAllMocks();
		eventpublicguestGuestRsvp.mockResolvedValue({
			data: { message: 'Check your email' },
			error: undefined,
			response: { ok: true, status: 200 }
		});
		await new Promise((resolve) => setTimeout(resolve, 30));
		document.body.style.pointerEvents = '';
	});
	const note = () => screen.queryByRole('textbox', { name: m['rsvpNoteDialog.noteLabel']() });

	it('takes 500 characters, the limit of an RSVP, and sends the note', async () => {
		renderDialog({ acceptsNotes: true });
		expect(note()).toHaveAttribute('maxlength', '500');
		expect(note()).toHaveAccessibleDescription(m['rsvpNoteDialog.counter']({ count: 0, max: 500 }));
		await fireEvent.input(note() as HTMLElement, { target: { value: ' no nuts ' } });
		await fillAndSubmit();

		await waitFor(() => expect(eventpublicguestGuestRsvp).toHaveBeenCalled());
		expect(eventpublicguestGuestRsvp.mock.calls[0][0].body.note).toBe('no nuts');
	});

	it('is not there when the event does not accept notes', () => {
		renderDialog();
		expect(note()).toBeNull();
	});
});

describe('GuestRsvpDialog — questionnaire as a way out', () => {
	const href = '/events/o/e/questionnaire/q1';
	const cta = () => screen.queryByRole('link', { name: m['guestQuestionnaire.cardCta']() });

	beforeEach(async () => {
		vi.clearAllMocks();
		await new Promise((resolve) => setTimeout(resolve, 30));
		document.body.style.pointerEvents = '';
	});

	async function refuse(nextStep: string, questionnaireHref: string | null): Promise<void> {
		eventpublicguestGuestRsvp.mockResolvedValue({
			data: undefined,
			error: { allowed: false, next_step: nextStep, reason: 'Not yet.' },
			response: { ok: false, status: 400 }
		});
		renderDialog({ questionnaireHref });
		await fillAndSubmit();
		await screen.findByRole('link', { name: 'create an account' });
	}

	it('links to the questionnaire before the login link', async () => {
		await refuse('complete_questionnaire', href);
		const createAccount = screen.getByRole('link', { name: 'create an account' });
		expect(cta()).toHaveAttribute('href', href);
		expect(cta()?.compareDocumentPosition(createAccount)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
	});

	it.each([
		['the page has no questionnaire', 'complete_questionnaire', null],
		['the next step is another one', 'become_member', href]
	])('keeps only login and register when %s', async (_name, nextStep, questionnaireHref) => {
		await refuse(nextStep, questionnaireHref);
		expect(cta()).toBeNull();
	});
});
