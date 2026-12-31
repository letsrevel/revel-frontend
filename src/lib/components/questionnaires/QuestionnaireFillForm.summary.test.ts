import { render, screen, within, fireEvent, waitFor } from '@testing-library/svelte';
import { createRawSnippet } from 'svelte';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { toast } from 'svelte-sonner';
import QuestionnaireFillForm from './QuestionnaireFillForm.svelte';
import { QuestionnaireAnswers } from './questionnaire-answers.svelte';
import type { QuestionnaireSchema } from '$lib/api/generated';

vi.mock('svelte-sonner', () => ({ toast: { error: vi.fn(), info: vi.fn(), success: vi.fn() } }));

const base = { is_mandatory: true, allow_multiple_answers: false };
const options = (...ids: string[]) => ids.map((id, order) => ({ id, option: id, order }));

const QUESTIONNAIRE: QuestionnaireSchema = {
	id: 'q-1',
	name: 'Entry',
	evaluation_mode: 'manual',
	multiple_choice_questions: [
		{ ...base, id: 'radio', question: '**Pick** one', order: 1, options: options('Yes', 'No') },
		{ ...base, id: 'box', question: 'Agree?', order: 2, options: options('I agree') }
	],
	free_text_questions: [
		{ ...base, id: 'why', question: 'Why?', order: 1, depends_on_option_id: 'Yes' }
	],
	file_upload_questions: []
};

function renderForm(props: Record<string, unknown> = {}) {
	const onSubmit = vi.fn();
	const view = render(QuestionnaireFillForm, {
		props: { questionnaire: QUESTIONNAIRE, onSubmit, onCancel: vi.fn(), ...props }
	});
	return { onSubmit, ...view };
}

const submit = () => screen.getByRole('button', { name: 'Submit Questionnaire' });
const summary = () => screen.queryByRole('alert');
const links = () => within(screen.getByRole('alert')).getAllByRole('link');

describe('QuestionnaireFillForm: error summary', () => {
	beforeEach(() => vi.clearAllMocks());

	it('keeps the disabled button and the hint line by default', async () => {
		const { container } = renderForm();
		expect(submit()).toBeDisabled();
		expect(screen.getByText(/please answer all required questions/i)).toBeInTheDocument();
		await fireEvent.submit(container.querySelector('form') as HTMLFormElement);
		expect(toast.error).toHaveBeenCalled();
		expect(screen.queryByText('Some answers are missing')).toBeNull();
	});

	it('lists the missing questions above the form and takes the focus', async () => {
		const { onSubmit, container } = renderForm({ errorSummary: true });
		expect(submit()).toBeEnabled();
		expect(screen.queryByText(/please answer all required questions/i)).toBeNull();
		expect(summary()).toBeNull();

		await fireEvent.click(submit());

		const heading = await screen.findByRole('heading', { name: 'Some answers are missing' });
		await waitFor(() => expect(heading).toHaveFocus());
		expect(container.querySelector('form')?.firstElementChild).toBe(summary());
		expect(links().map((link) => link.textContent?.trim())).toEqual(['Pick one', 'Agree?']);
		expect(onSubmit).not.toHaveBeenCalled();
		expect(toast.error).not.toHaveBeenCalled();
	});

	it('moves the focus to radios, checkboxes and conditional textareas', async () => {
		renderForm({ errorSummary: true });
		await fireEvent.click(submit());

		await fireEvent.click(screen.getByRole('link', { name: 'Pick one' }));
		expect(screen.getByRole('radio', { name: 'Yes' })).toHaveFocus();
		expect(screen.getByRole('radio', { name: 'Yes' })).not.toBeChecked();

		await fireEvent.click(screen.getByRole('link', { name: 'Agree?' }));
		expect(screen.getByRole('checkbox', { name: 'I agree' })).toHaveFocus();

		await fireEvent.click(screen.getByRole('radio', { name: 'Yes' }));
		await fireEvent.click(screen.getByRole('link', { name: 'Why?' }));
		expect(screen.getByRole('textbox', { name: /why/i })).toHaveFocus();
	});

	it('goes away once nothing is missing, and only a submit brings it back', async () => {
		const { onSubmit } = renderForm({ errorSummary: true });
		await fireEvent.click(submit());
		await fireEvent.click(screen.getByRole('radio', { name: 'No' }));
		expect(links()).toHaveLength(1);
		const box = screen.getByRole('checkbox', { name: 'I agree' });
		await fireEvent.click(box);
		await waitFor(() => expect(summary()).toBeNull());
		await fireEvent.click(box);
		expect(summary()).toBeNull();
		await fireEvent.click(box);
		await fireEvent.click(submit());
		expect(onSubmit).toHaveBeenCalledTimes(1);
	});

	it('shows the summary also while the bot check has no token', async () => {
		renderForm({ errorSummary: true, turnstileSiteKey: 'site-key' });
		expect(submit()).toBeEnabled();
		await fireEvent.click(submit());
		expect(await screen.findByRole('alert')).toHaveTextContent('Some answers are missing');
	});

	it('disables the button while submitting', () => {
		renderForm({ errorSummary: true, submitting: true });
		expect(screen.getByRole('button', { name: /submitting/i })).toBeDisabled();
	});

	it('describes a free text field by its error', async () => {
		renderForm({ errorSummary: true });
		await fireEvent.click(screen.getByRole('radio', { name: 'Yes' }));
		const field = screen.getByRole('textbox', { name: /why/i });
		expect(field).not.toHaveAttribute('aria-invalid');
		await fireEvent.click(submit());
		expect(field).toHaveAttribute('aria-invalid', 'true');
		expect(field).toHaveAccessibleDescription('This question is required');
		await fireEvent.input(field, { target: { value: 'because' } });
		expect(field).not.toHaveAttribute('aria-describedby');
	});

	it('takes own button labels and an extra block above the buttons', () => {
		const extra = createRawSnippet(() => ({ render: () => '<p>Extra line</p>' }));
		renderForm({ submitLabel: 'Next', cancelLabel: 'Back', extra });
		const back = screen.getByRole('button', { name: 'Back' });
		expect(screen.getByRole('button', { name: 'Next' })).toBeInTheDocument();
		expect(
			screen.getByText('Extra line').compareDocumentPosition(back) &
				Node.DOCUMENT_POSITION_FOLLOWING
		).toBeTruthy();
	});

	it('keeps the answers of an external instance across a remount', async () => {
		const answers = new QuestionnaireAnswers(QUESTIONNAIRE);
		const first = renderForm({ answers });
		await fireEvent.click(screen.getByRole('radio', { name: 'Yes' }));
		await fireEvent.input(screen.getByRole('textbox', { name: /why/i }), {
			target: { value: 'because' }
		});
		first.unmount();

		renderForm({ answers });
		expect(screen.getByRole('radio', { name: 'Yes' })).toBeChecked();
		expect(screen.getByRole('textbox', { name: /why/i })).toHaveValue('because');
	});
});
