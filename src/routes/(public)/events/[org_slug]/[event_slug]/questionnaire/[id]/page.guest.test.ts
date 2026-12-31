import { recordLiveTexts } from '$lib/test-utils/live-region';
import { render, screen, waitFor } from '@testing-library/svelte';
import { userEvent } from '@testing-library/user-event';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { QueryClient } from '@tanstack/svelte-query';
import QueryClientTestWrapper from '$lib/test-utils/QueryClientTestWrapper.svelte';
import Page from './+page.svelte';
import type { QuestionnaireSchema } from '$lib/api/generated/types.gen';

const submitMock = vi.hoisted(() => vi.fn());
vi.mock('$lib/api', () => ({ eventpublicattendanceSubmitQuestionnaire: submitMock }));
vi.mock('svelte-sonner', () => ({ toast: { info: vi.fn(), success: vi.fn(), error: vi.fn() } }));
vi.mock('$app/navigation', () => ({ goto: vi.fn(), invalidateAll: vi.fn() }));
vi.mock('$app/state', () => ({
	page: {
		get url() {
			return new URL('http://localhost/events/acme/party/questionnaire/q-1');
		}
	}
}));

const DRAFT_KEY = 'revel:guest-questionnaire-draft:ev-1';

const QUESTIONNAIRE: QuestionnaireSchema = {
	id: 'q-1',
	name: 'Entry questionnaire',
	description: 'Read this first.',
	evaluation_mode: 'manual',
	multiple_choice_questions: [],
	free_text_questions: [{ id: 't', question: 'Why?', is_mandatory: false, order: 1 }],
	file_upload_questions: []
};

function renderPage(guest: unknown) {
	const data = {
		turnstileSiteKey: null,
		questionnaire: QUESTIONNAIRE,
		guest,
		event: {
			id: 'ev-1',
			name: 'Party',
			slug: 'party',
			requires_ticket: true,
			organization: { name: 'Acme', slug: 'acme', logo: null, logo_thumbnail_url: null }
		}
	};
	return render(QueryClientTestWrapper, {
		props: {
			client: new QueryClient({ defaultOptions: { mutations: { retry: false } } }),
			component: Page,
			componentProps: { data } as unknown as Record<string, unknown>
		}
	});
}

function saveDraft(answers: Record<string, unknown>): void {
	window.sessionStorage.setItem(
		DRAFT_KEY,
		JSON.stringify({ version: 1, savedAt: Date.now(), step: 1, skipped: [], answers })
	);
}

const DRAFT = { 'q-1': { multipleChoice: {}, freeText: { t: 'Typed as a guest' } } };
const notice = () =>
	screen.queryByText('We filled in the answers that you gave before in this tab.', {
		ignore: '.sr-only'
	});
const title = () => screen.getByRole('heading', { level: 1 });

beforeEach(() => {
	window.sessionStorage.clear();
	submitMock.mockReset();
});

describe('signed-in person', () => {
	it('gets no notice and an empty form without a draft', () => {
		renderPage(null);
		expect(notice()).toBeNull();
		expect(screen.getByRole('textbox', { name: 'Why?' })).toHaveValue('');
		expect(screen.getByText('Read this first.')).toBeInTheDocument();
	});

	it('finds the answers of this tab and can remove them', async () => {
		saveDraft(DRAFT);
		renderPage(null);
		await waitFor(() => expect(notice()).toBeInTheDocument());
		expect(screen.getByRole('textbox', { name: 'Why?' })).toHaveValue('Typed as a guest');
		await userEvent.setup().click(screen.getByRole('button', { name: 'Remove these answers' }));
		expect(screen.getByRole('textbox', { name: 'Why?' })).toHaveValue('');
		expect(notice()).toBeNull();
		expect(window.sessionStorage.getItem(DRAFT_KEY)).toBeNull();
	});

	it('drops the draft of this questionnaire after a successful submit', async () => {
		saveDraft({ ...DRAFT, 'q-2': { multipleChoice: {}, freeText: { x: 'other' } } });
		submitMock.mockResolvedValue({ data: { requires_evaluation: false } });
		renderPage(null);
		await waitFor(() => expect(notice()).toBeInTheDocument());
		await userEvent.setup().click(screen.getByRole('button', { name: 'Submit Questionnaire' }));
		await screen.findByText("You're all set!");
		const left = window.sessionStorage.getItem(DRAFT_KEY);
		expect(left).not.toContain('Typed as a guest');
		expect(left).toContain('other');
	});
});

describe('guest', () => {
	const open = (questionnaires: QuestionnaireSchema[]) => ({
		state: 'open',
		questionnaires,
		eventToken: null
	});

	it('shows the flow with the questionnaire name as title when there is one', () => {
		renderPage(open([QUESTIONNAIRE]));
		expect(title()).toHaveTextContent('Entry questionnaire');
		expect(screen.getByRole('button', { name: 'Next' })).toBeInTheDocument();
		expect(screen.queryByRole('button', { name: 'Submit Questionnaire' })).toBeNull();
		expect(screen.getAllByText('Read this first.')).toHaveLength(1);
	});

	it('does not use one questionnaire name as title when there are two', () => {
		renderPage(open([QUESTIONNAIRE, { ...QUESTIONNAIRE, id: 'q-2', name: 'Other' }]));
		expect(title()).toHaveTextContent('This event has questions for you');
		expect(screen.getByText('Answer them first. You do not need an account.')).toBeInTheDocument();
		expect(screen.getAllByText('Party').length).toBeGreaterThan(0);
	});

	it.each([
		['needs_account', 'These questions need an account'],
		['closed', 'This event is not taking answers right now'],
		['deadline', 'The time to answer has ended']
	])('shows the %s notice and no form', (state, heading) => {
		saveDraft(DRAFT);
		renderPage({ state });
		expect(screen.getByRole('heading', { name: heading })).toBeInTheDocument();
		expect(screen.queryByRole('textbox')).toBeNull();
		expect(notice()).toBeNull();
	});
});

describe('signed-in page: draft accessibility', () => {
	it('fills a live region that was there before the text', async () => {
		saveDraft(DRAFT);
		const liveTexts = recordLiveTexts();
		renderPage(null);
		expect(screen.getByRole('status')).toHaveClass('sr-only');
		expect(liveTexts()).toContainEqual(expect.stringContaining('We filled in the answers'));
	});

	it('moves the focus to the title when the answers are removed', async () => {
		saveDraft(DRAFT);
		renderPage(null);
		await userEvent
			.setup()
			.click(await screen.findByRole('button', { name: 'Remove these answers' }));
		await waitFor(() => expect(title()).toHaveFocus());
		expect(title()).toHaveAttribute('tabindex', '-1');
		expect(screen.getByRole('status')).toHaveTextContent(/^$/);
	});
});
