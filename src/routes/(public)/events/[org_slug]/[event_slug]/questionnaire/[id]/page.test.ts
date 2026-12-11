import { render, screen, waitFor } from '@testing-library/svelte';
import { userEvent } from '@testing-library/user-event';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { QueryClient } from '@tanstack/svelte-query';
import QueryClientTestWrapper from '$lib/test-utils/QueryClientTestWrapper.svelte';
import Page from './+page.svelte';
import type { QuestionnaireSchema } from '$lib/api/generated/types.gen';

const submitMock = vi.hoisted(() => vi.fn());
vi.mock('$lib/api', () => ({
	eventpublicattendanceSubmitQuestionnaire: submitMock
}));

vi.mock('svelte-sonner', () => ({ toast: { info: vi.fn(), success: vi.fn(), error: vi.fn() } }));
vi.mock('$app/navigation', () => ({ goto: vi.fn(), invalidateAll: vi.fn() }));
vi.mock('$app/state', () => ({
	page: {
		get url() {
			return new URL('http://localhost/events/acme/party/questionnaire/q-1');
		}
	}
}));

/** No questions: every "required" answer is vacuously given, so only Turnstile gates Submit. */
const QUESTIONNAIRE: QuestionnaireSchema = {
	id: 'q-1',
	name: 'Entry questionnaire',
	description: null,
	evaluation_mode: 'automatic',
	multiple_choice_questions: [],
	free_text_questions: [],
	file_upload_questions: []
};

function renderPage(turnstileSiteKey: string | null) {
	const data = {
		turnstileSiteKey,
		questionnaire: QUESTIONNAIRE,
		event: {
			id: 'ev-1',
			name: 'Party',
			slug: 'party',
			requires_ticket: false,
			organization: { name: 'Acme', slug: 'acme', logo: null, logo_thumbnail_url: null }
		}
	};
	return render(QueryClientTestWrapper, {
		props: {
			client: new QueryClient({
				defaultOptions: { queries: { retry: false }, mutations: { retry: false } }
			}),
			component: Page,
			componentProps: { data } as unknown as Record<string, unknown>
		}
	});
}

describe('Event questionnaire fill page — Turnstile', () => {
	const api = { render: vi.fn(), reset: vi.fn(), remove: vi.fn() };
	let solve: (token: string) => void;

	beforeEach(() => {
		submitMock.mockReset();
		api.render.mockReset();
		api.reset.mockReset();
		api.render.mockImplementation((_el: HTMLElement, opts: { callback: (t: string) => void }) => {
			solve = opts.callback;
			return 'widget-1';
		});
		window.turnstile = api;
	});

	afterEach(() => {
		delete window.turnstile;
	});

	it('gates Submit on the token, sends it, and resets with the backend message after a 400', async () => {
		submitMock.mockResolvedValue({
			data: undefined,
			error: { detail: 'Bot verification failed. Please try again.' }
		});
		renderPage('site-key');
		const button = screen.getByRole('button', { name: 'Submit Questionnaire' });
		expect(button).toBeDisabled();
		await waitFor(() => expect(api.render).toHaveBeenCalled());
		solve('ts-tok');
		await waitFor(() => expect(button).toBeEnabled());
		await userEvent.setup().click(button);

		await waitFor(() =>
			expect(submitMock).toHaveBeenCalledWith(
				expect.objectContaining({
					body: expect.objectContaining({ status: 'ready', turnstile_token: 'ts-tok' })
				})
			)
		);
		expect(await screen.findByText('Bot verification failed. Please try again.')).toBeVisible();
		await waitFor(() => expect(api.reset).toHaveBeenCalledTimes(1));
		expect(screen.getByRole('button', { name: 'Submit Questionnaire' })).toBeDisabled();
	});

	it('shows no widget and leaves Submit enabled without a site key', () => {
		renderPage(null);
		expect(screen.queryByTestId('turnstile')).toBeNull();
		expect(screen.getByRole('button', { name: 'Submit Questionnaire' })).toBeEnabled();
	});
});
