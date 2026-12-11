import { render, screen, waitFor, fireEvent } from '@testing-library/svelte';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import QuestionnaireFillForm from './QuestionnaireFillForm.svelte';
import type { QuestionnaireSchema } from '$lib/api/generated/types.gen';

vi.mock('svelte-sonner', () => ({ toast: { error: vi.fn(), info: vi.fn(), success: vi.fn() } }));

/** No questions: every required answer is vacuously given, so only Turnstile can gate Submit. */
const QUESTIONNAIRE: QuestionnaireSchema = {
	id: 'q-1',
	name: 'Entry questionnaire',
	description: null,
	evaluation_mode: 'automatic',
	multiple_choice_questions: [],
	free_text_questions: [],
	file_upload_questions: []
};

describe('QuestionnaireFillForm — Turnstile', () => {
	const api = { render: vi.fn(), reset: vi.fn(), remove: vi.fn() };
	let solve: (token: string) => void;

	beforeEach(() => {
		vi.clearAllMocks();
		api.render.mockImplementation((_el: HTMLElement, opts: { callback: (t: string) => void }) => {
			solve = opts.callback;
			return 'widget-1';
		});
		window.turnstile = api;
	});

	afterEach(() => {
		delete window.turnstile;
	});

	function renderForm(props: Record<string, unknown> = {}) {
		const onSubmit = vi.fn();
		const view = render(QuestionnaireFillForm, {
			props: { questionnaire: QUESTIONNAIRE, onSubmit, onCancel: vi.fn(), ...props }
		});
		return { onSubmit, ...view };
	}

	const submitButton = () => screen.getByRole('button', { name: /submit/i });

	it('shows the widget and keeps Submit disabled until a token arrives', async () => {
		renderForm({ turnstileSiteKey: 'site-key' });
		expect(screen.getByTestId('turnstile')).toBeInTheDocument();
		expect(submitButton()).toBeDisabled();
		await waitFor(() => expect(api.render).toHaveBeenCalled());
		solve('ts-tok');
		await waitFor(() => expect(submitButton()).toBeEnabled());
	});

	it('does not submit the form without a token (for example Enter in a field)', async () => {
		const { onSubmit, container } = renderForm({ turnstileSiteKey: 'site-key' });
		await waitFor(() => expect(api.render).toHaveBeenCalled());
		const form = container.querySelector('form');
		expect(form).not.toBeNull();
		await fireEvent.submit(form as HTMLFormElement);
		expect(onSubmit).not.toHaveBeenCalled();
	});

	it('renders the compact widget on a phone-width viewport', async () => {
		const original = window.matchMedia;
		window.matchMedia = vi.fn().mockReturnValue({ matches: true }) as unknown as typeof original;
		try {
			renderForm({ turnstileSiteKey: 'site-key' });
			await waitFor(() => expect(api.render).toHaveBeenCalled());
			expect(api.render.mock.calls[0][1]).toMatchObject({ size: 'compact' });
		} finally {
			window.matchMedia = original;
		}
	});

	it('renders the normal widget on a wide viewport', async () => {
		renderForm({ turnstileSiteKey: 'site-key' });
		await waitFor(() => expect(api.render).toHaveBeenCalled());
		expect(api.render.mock.calls[0][1]).toMatchObject({ size: 'normal' });
	});

	it('sends the token in the ready payload', async () => {
		const { onSubmit } = renderForm({ turnstileSiteKey: 'site-key' });
		await waitFor(() => expect(api.render).toHaveBeenCalled());
		solve('ts-tok');
		await waitFor(() => expect(submitButton()).toBeEnabled());
		await fireEvent.click(submitButton());
		expect(onSubmit).toHaveBeenCalledTimes(1);
		expect(onSubmit.mock.calls[0][0]).toMatchObject({
			questionnaire_id: 'q-1',
			status: 'ready',
			turnstile_token: 'ts-tok'
		});
	});

	it('resets the widget and gates Submit again after a failed submit', async () => {
		const { rerender } = renderForm({ turnstileSiteKey: 'site-key' });
		await waitFor(() => expect(api.render).toHaveBeenCalled());
		solve('ts-tok');
		await waitFor(() => expect(submitButton()).toBeEnabled());
		await fireEvent.click(submitButton());
		await rerender({ submitting: true });
		expect(api.reset).not.toHaveBeenCalled();
		await rerender({ submitting: false, submitted: false, submitError: 'Bot check failed' });
		await waitFor(() => expect(api.reset).toHaveBeenCalledTimes(1));
		expect(submitButton()).toBeDisabled();
		expect(screen.getByRole('alert')).toHaveTextContent('Bot check failed');
	});

	it('does not reset the widget after a successful submit', async () => {
		const { rerender } = renderForm({ turnstileSiteKey: 'site-key' });
		await waitFor(() => expect(api.render).toHaveBeenCalled());
		solve('ts-tok');
		await waitFor(() => expect(submitButton()).toBeEnabled());
		await rerender({ submitting: true });
		await rerender({ submitting: false, submitted: true });
		expect(api.reset).not.toHaveBeenCalled();
	});

	it('renders no widget, enables Submit and sends no token without a site key', async () => {
		const { onSubmit } = renderForm({ turnstileSiteKey: null });
		expect(screen.queryByTestId('turnstile')).toBeNull();
		expect(submitButton()).toBeEnabled();
		await fireEvent.click(submitButton());
		expect(onSubmit.mock.calls[0][0]).not.toHaveProperty('turnstile_token');
	});
});
