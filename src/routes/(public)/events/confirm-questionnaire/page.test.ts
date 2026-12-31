import { render, screen, waitFor, fireEvent } from '@testing-library/svelte';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import Page from './+page.svelte';
import type { ConfirmOutcome } from '$lib/server/guest-questionnaire-links';
import * as m from '$lib/paraglide/messages.js';

/** Stands in for `enhance`: counts the submits, then gives back `answer`. */
const posts = vi.hoisted(() => vi.fn());
const answer = vi.hoisted(() => ({ type: 'success' }));
const update = vi.hoisted(() => vi.fn());
vi.mock('$app/forms', () => ({
	enhance: (
		form: HTMLFormElement,
		submit: (input: { cancel: () => void }) => ((r: unknown) => unknown) | undefined
	) => {
		const onSubmit = async (event: Event) => {
			event.preventDefault();
			let cancelled = false;
			const done = submit({ cancel: () => (cancelled = true) });
			if (cancelled) return;
			posts(form.getAttribute('action'));
			await done?.({ result: answer, update });
		};
		form.addEventListener('submit', onSubmit);
		return { destroy: () => form.removeEventListener('submit', onSubmit) };
	}
}));

const EVENT_HREF = '/events/verein-x/summer-night';
const slugs = { organizationSlug: 'verein-x', eventSlug: 'summer-night', eventToken: null };
const context = { eventName: 'Summer Night', event: slugs };

const confirmed = (needsReview: boolean, requiresTicket: boolean): ConfirmOutcome => ({
	state: 'confirmed',
	eventName: 'Summer Night',
	...slugs,
	needsReview,
	requiresTicket
});

const props = (result?: ConfirmOutcome, token = 'tok/1') =>
	({ data: { token }, form: result ? { result } : undefined }) as never;

const renderPage = (result?: ConfirmOutcome, token?: string) =>
	render(Page, { props: props(result, token) });

const heading = () => screen.getByRole('heading', { level: 1 });
const sendButton = () =>
	screen.queryByRole('button', { name: m['guestQuestionnaire.send']() }) as HTMLButtonElement;
const home = () =>
	screen.queryByRole('link', { name: m['guest_attendance.common_goToHomepage']() });

beforeEach(() => {
	vi.clearAllMocks();
	answer.type = 'success';
});

describe('confirm-questionnaire page', () => {
	it('shows one button and sends nothing until a click', async () => {
		renderPage();
		expect(heading()).toHaveTextContent(m['guestQuestionnaire.confirmPageTitle']());
		expect(screen.getByText(m['guestQuestionnaire.confirmPrompt']())).toBeInTheDocument();
		expect(screen.getAllByRole('button')).toHaveLength(1);
		expect(sendButton().closest('form')).toHaveAttribute('method', 'POST');
		expect(posts).not.toHaveBeenCalled();
		expect(document.head.querySelector('meta[name="robots"]')).toHaveAttribute(
			'content',
			'noindex,nofollow'
		);
		expect(document.head.querySelector('meta[name="referrer"]')).toHaveAttribute(
			'content',
			'strict-origin'
		);
		await fireEvent.click(sendButton());
		expect(posts).toHaveBeenCalledExactlyOnceWith('?token=tok%2F1');
		await waitFor(() =>
			expect(update).toHaveBeenCalledWith({ reset: false, invalidateAll: false })
		);
	});

	it('keeps the button when the POST does not reach the server', async () => {
		answer.type = 'error';
		renderPage();
		await fireEvent.click(sendButton());
		expect(await screen.findByRole('alert')).toHaveTextContent(
			m['guestQuestionnaire.sendFailed']()
		);
		expect(sendButton()).toBeInTheDocument();
		expect(update).not.toHaveBeenCalled();
	});

	it('takes the failure text away while the request runs, so that it is announced again', async () => {
		let finish: (() => void) | undefined;
		update.mockReturnValueOnce(new Promise<void>((done) => (finish = done)));
		renderPage({ state: 'error' });
		await fireEvent.click(sendButton());
		expect(screen.queryByRole('alert')).not.toBeInTheDocument();
		finish?.();
		expect(await screen.findByRole('alert')).toHaveTextContent(
			m['guestQuestionnaire.sendFailed']()
		);
	});

	it.each([
		['after a success', { ...confirmed(false, true), eventToken: 'inv/1' }],
		['after a refusal', { state: 'closed', ...context, event: { ...slugs, eventToken: 'inv/1' } }]
	] as [string, ConfirmOutcome][])(
		'opens the event with the invitation link of the guest %s',
		(_name, result) => {
			renderPage(result);
			expect(screen.getByRole('link')).toHaveAttribute('href', `${EVENT_HREF}?et=inv%2F1`);
		}
	);

	it('shows the invalid link state without a token', () => {
		renderPage(undefined, '');
		expect(screen.getByText(m['guestQuestionnaire.invalidLink']())).toBeInTheDocument();
		expect(sendButton()).not.toBeInTheDocument();
		expect(home()).toHaveAttribute('href', '/');
	});

	it('shows the invalid link state after a refused token, with no retry', () => {
		renderPage({ state: 'invalid' });
		expect(screen.getByText(m['guestQuestionnaire.invalidLink']())).toBeInTheDocument();
		expect(sendButton()).not.toBeInTheDocument();
	});

	it.each([
		['throttled', 'tooManyRequests'],
		['error', 'sendFailed']
	] as const)('keeps the button for a retry on %s', (state, key) => {
		renderPage({ state });
		expect(screen.getByRole('alert')).toHaveTextContent(m[`guestQuestionnaire.${key}`]());
		expect(sendButton()).toBeInTheDocument();
	});

	const event = { event: 'Summer Night' };
	it.each([
		['review', true, true, 'confirmedReview', 'backToEvent'],
		['ticket', false, true, 'confirmedTicket', 'confirmedCtaTicket'],
		['rsvp', false, false, 'confirmedRsvp', 'confirmedCtaRsvp']
	] as const)('shows the %s success', async (_name, review, ticket, body, cta) => {
		const view = renderPage();
		await view.rerender(props(confirmed(review, ticket)));
		expect(heading()).toHaveTextContent(m['guestQuestionnaire.confirmedTitle']());
		expect(screen.getByText(m[`guestQuestionnaire.${body}`](event))).toBeInTheDocument();
		expect(screen.getByRole('link', { name: m[`guestQuestionnaire.${cta}`]() })).toHaveAttribute(
			'href',
			EVENT_HREF
		);
		expect(sendButton()).not.toBeInTheDocument();
		await waitFor(() => expect(heading()).toHaveFocus());
	});

	it.each([
		['expired', 'expiredTitle', 'expiredBody'],
		['closed', 'closedTitle', 'closedBody'],
		['deadline', 'deadlineTitle', 'deadlineBody']
	] as const)('shows the %s refusal with a link to the event', (state, title, body) => {
		renderPage({ state, ...context });
		expect(heading()).toHaveTextContent(m[`guestQuestionnaire.${title}`]());
		expect(screen.getByText(m[`guestQuestionnaire.${body}`]())).toBeInTheDocument();
		expect(
			screen.getByRole('link', { name: m['guestQuestionnaire.answerAgain']() })
		).toHaveAttribute('href', EVENT_HREF);
		expect(home()).not.toBeInTheDocument();
		expect(sendButton()).not.toBeInTheDocument();
	});

	it('links to the homepage when the refusal names no event', () => {
		renderPage({ state: 'expired', eventName: null, event: null });
		expect(home()).toHaveAttribute('href', '/');
		expect(
			screen.queryByRole('link', { name: m['guestQuestionnaire.answerAgain']() })
		).not.toBeInTheDocument();
	});

	it.each([
		['About you', m['guestQuestionnaire.refusedTitle']({ questionnaire: 'About you' })],
		[null, m['guestQuestionnaire.confirmFailedTitle']()]
	])('titles a refused questionnaire named %s', (questionnaireName, title) => {
		renderPage({ state: 'refused', questionnaireName, detail: 'No attempts left.', ...context });
		expect(heading()).toHaveTextContent(title);
		expect(screen.getByText('No attempts left.')).toBeInTheDocument();
		expect(sendButton()).not.toBeInTheDocument();
	});

	it('offers the login to an account, without the token in the link', () => {
		renderPage({ state: 'account_exists', detail: 'Please log in.' });
		expect(heading()).toHaveTextContent(m['guestQuestionnaire.confirmFailedTitle']());
		expect(screen.getByText('Please log in.')).toBeInTheDocument();
		expect(screen.getByRole('link', { name: m['guestQuestionnaire.logIn']() })).toHaveAttribute(
			'href',
			'/login'
		);
	});
});
