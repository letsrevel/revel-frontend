import { render, screen, waitFor, fireEvent } from '@testing-library/svelte';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import Page from './+page.svelte';
import type { DeleteAnswersOutcome, GuestAnswers } from '$lib/server/guest-questionnaire-links';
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

type Shown = Extract<GuestAnswers, { state: 'pending' | 'submitted' }>;
const submitted: Shown = {
	state: 'submitted',
	eventName: 'Summer Night',
	organizationName: 'Verein X',
	questionnaires: ['About you', 'House rules'],
	endsApprovalEverywhere: false,
	keepsVerdict: false
};

const props = (answers: GuestAnswers, result?: DeleteAnswersOutcome) =>
	({ data: { token: 'tok/1', answers }, form: result ? { result } : undefined }) as never;

const renderPage = (answers: GuestAnswers = submitted, result?: DeleteAnswersOutcome) =>
	render(Page, { props: props(answers, result) });

const heading = () => screen.getByRole('heading', { level: 1 });
const details = () =>
	screen.getByText(m['guestQuestionnaire.deleteButton']()).closest('details') as HTMLDetailsElement;
const confirmButton = () =>
	screen.getByText(m['guestQuestionnaire.deleteConfirm']()).closest('button') as HTMLButtonElement;

const LINES = [
	'deleteTicketsStay',
	'deleteApproval',
	'deleteApprovalEverywhere',
	'deleteKeepsVerdict',
	'deletePending'
] as const;

beforeEach(() => {
	vi.clearAllMocks();
	answer.type = 'success';
});

describe('delete-answers page', () => {
	it.each([
		['submitted', {}, ['deleteTicketsStay', 'deleteApproval']],
		[
			'submitted, shared approval',
			{ endsApprovalEverywhere: true },
			['deleteTicketsStay', 'deleteApproval', 'deleteApprovalEverywhere']
		],
		[
			'submitted, kept verdict',
			{ keepsVerdict: true },
			['deleteTicketsStay', 'deleteApproval', 'deleteKeepsVerdict']
		],
		[
			'submitted, one approved for other events too and one not accepted',
			{ keepsVerdict: true, endsApprovalEverywhere: true },
			['deleteTicketsStay', 'deleteApproval', 'deleteApprovalEverywhere', 'deleteKeepsVerdict']
		],
		['pending', { state: 'pending' }, ['deletePending']]
	] as const)('says what a delete does: %s', (_name, change, lines) => {
		const answers: Shown = { ...submitted, ...change };
		renderPage(answers);
		const names = { organization: 'Verein X', event: 'Summer Night' };
		const intro =
			answers.state === 'pending'
				? m['guestQuestionnaire.deleteIntroPending'](names)
				: m['guestQuestionnaire.deleteIntroSubmitted'](names);
		expect(screen.getByText(intro)).toBeInTheDocument();
		expect(screen.getByText(m['guestQuestionnaire.deleteList']())).toBeInTheDocument();
		expect(screen.getAllByRole('listitem').map((item) => item.textContent)).toEqual([
			'About you',
			'House rules'
		]);
		const shown = LINES.filter((key) => screen.queryByText(m[`guestQuestionnaire.${key}`]()));
		expect(shown).toEqual([...lines]);
		// Before the question, not inside it.
		expect(details().open).toBe(false);
		for (const key of lines) {
			expect(details()).not.toContainElement(screen.getByText(m[`guestQuestionnaire.${key}`]()));
		}
		expect(posts).not.toHaveBeenCalled();
		expect(document.head.querySelector('meta[name="robots"]')).toHaveAttribute(
			'content',
			'noindex,nofollow'
		);
		expect(document.head.querySelector('meta[name="referrer"]')).toHaveAttribute(
			'content',
			'strict-origin'
		);
	});

	it('asks once, moves focus to the question, and back on cancel', async () => {
		renderPage();
		const trigger = screen.getByText(m['guestQuestionnaire.deleteButton']());
		await fireEvent.click(trigger);
		const question = screen.getByRole('heading', {
			name: m['guestQuestionnaire.deleteQuestion']()
		});
		await waitFor(() => expect(question).toHaveFocus());
		expect(screen.getByText(m['guestQuestionnaire.deleteCannotUndo']())).toBeInTheDocument();
		await fireEvent.click(screen.getByText(m['guestQuestionnaire.deleteCancel']()));
		expect(details().open).toBe(false);
		expect(trigger).toHaveFocus();
		expect(posts).not.toHaveBeenCalled();
	});

	it('posts only from the confirm button, keeps ?token=, and keeps the data', async () => {
		renderPage();
		await fireEvent.click(screen.getByText(m['guestQuestionnaire.deleteButton']()));
		expect(confirmButton().closest('form')).toHaveAttribute('method', 'POST');
		await fireEvent.click(confirmButton());
		expect(posts).toHaveBeenCalledExactlyOnceWith('?token=tok%2F1');
		await waitFor(() =>
			expect(update).toHaveBeenCalledWith({ reset: false, invalidateAll: false })
		);
	});

	it('keeps the page when the POST does not reach the server', async () => {
		answer.type = 'error';
		renderPage();
		await fireEvent.click(screen.getByText(m['guestQuestionnaire.deleteButton']()));
		await fireEvent.click(confirmButton());
		expect(await screen.findByRole('alert')).toHaveTextContent(
			m['guestQuestionnaire.deleteFailed']()
		);
		expect(update).not.toHaveBeenCalled();
	});

	it.each([
		['throttled', 'tooManyRequests'],
		['error', 'deleteFailed']
	] as const)('keeps the text and the question open after a %s delete', (result, key) => {
		renderPage(submitted, result);
		expect(screen.getByRole('alert')).toHaveTextContent(m[`guestQuestionnaire.${key}`]());
		expect(screen.getByText(m['guestQuestionnaire.deleteList']())).toBeInTheDocument();
		expect(details().open).toBe(true);
	});

	it('takes the failure text away while the request runs, so that it is announced again', async () => {
		let finish: (() => void) | undefined;
		update.mockReturnValueOnce(new Promise<void>((done) => (finish = done)));
		renderPage(submitted, 'error');
		await fireEvent.click(confirmButton());
		expect(screen.queryByRole('alert')).not.toBeInTheDocument();
		finish?.();
		expect(await screen.findByRole('alert')).toHaveTextContent(
			m['guestQuestionnaire.deleteFailed']()
		);
	});

	it('shows the result of a delete and focuses its title', async () => {
		const view = renderPage();
		await view.rerender(props(submitted, 'deleted'));
		expect(heading()).toHaveTextContent(m['guestQuestionnaire.deletedTitle']());
		expect(screen.getByText(m['guestQuestionnaire.deletedBody']())).toBeInTheDocument();
		expect(screen.queryByText('About you')).not.toBeInTheDocument();
		await waitFor(() => expect(heading()).toHaveFocus());
	});

	it('shows the deleted state that load read', () => {
		renderPage({ state: 'deleted' });
		expect(heading()).toHaveTextContent(m['guestQuestionnaire.deletedTitle']());
		expect(screen.queryByText(m['guestQuestionnaire.deleteButton']())).not.toBeInTheDocument();
	});

	it.each([
		['load', { state: 'not_found' }, undefined],
		['the delete', submitted, 'not_found']
	] as const)('shows an invalid link from %s', (_name, answers, result) => {
		renderPage(answers, result);
		expect(screen.getByText(m['guestQuestionnaire.invalidLink']())).toBeInTheDocument();
		expect(screen.queryByText(m['guestQuestionnaire.deleteButton']())).not.toBeInTheDocument();
	});

	it.each([
		['throttled', 'throttledTitle', 'tooManyRequests'],
		['error', 'loadErrorTitle', 'loadErrorBody']
	] as const)('offers a reload on the %s view', (state, title, body) => {
		renderPage({ state });
		expect(heading()).toHaveTextContent(m[`guestQuestionnaire.${title}`]());
		expect(screen.getByText(m[`guestQuestionnaire.${body}`]())).toBeInTheDocument();
		// By text: testing-library gives `href=""` no link role, browsers do.
		const retry = screen.getByText(m['guestQuestionnaire.retry']());
		expect(retry).toHaveAttribute('href', '');
		expect(retry).toHaveAttribute('data-sveltekit-reload');
	});
});
