import { render, screen, fireEvent } from '@testing-library/svelte';
import { describe, it, expect, vi } from 'vitest';
import { QueryClient } from '@tanstack/svelte-query';
import QueryClientTestWrapper from '$lib/test-utils/QueryClientTestWrapper.svelte';
import QuestionnaireFillForm from './QuestionnaireFillForm.svelte';
import { QuestionnaireAnswers } from './questionnaire-answers.svelte';
import type { QuestionnaireSchema } from '$lib/api/generated';

vi.mock('svelte-sonner', () => ({ toast: { error: vi.fn(), info: vi.fn(), success: vi.fn() } }));

const mc = { is_mandatory: true, allow_multiple_answers: false };
const options = (...ids: string[]) => ids.map((id, order) => ({ id, option: id, order }));
const empty = {
	id: 'q-1',
	name: 'Entry',
	evaluation_mode: 'manual' as const,
	multiple_choice_questions: [],
	free_text_questions: [],
	file_upload_questions: []
};

describe('QuestionnaireFillForm: names of groups', () => {
	const questionnaire: QuestionnaireSchema = {
		...empty,
		multiple_choice_questions: [
			{ ...mc, id: 'radio', question: 'Pick one', order: 1, options: options('Yes', 'No') },
			{ ...mc, id: 'box', question: 'Agree?', order: 2, options: options('I agree') },
			{
				...mc,
				is_mandatory: false,
				id: 'free',
				question: 'Maybe?',
				order: 3,
				options: options('a', 'b')
			}
		]
	};

	it('names radio and checkbox groups by the question', () => {
		render(QuestionnaireFillForm, {
			props: { questionnaire, onSubmit: vi.fn(), onCancel: vi.fn() }
		});
		const radios = screen.getByRole('radiogroup', { name: /Pick one.*required/i });
		expect(radios).toHaveAttribute('aria-required', 'true');
		expect(screen.getByRole('radiogroup', { name: 'Maybe?' })).toHaveAttribute(
			'aria-required',
			'false'
		);
		const group = screen.getByRole('group', { name: /Agree\?.*required/i });
		expect(group).not.toHaveAttribute('aria-required');
	});

	it('names the group of a file upload by the question', () => {
		render(QueryClientTestWrapper, {
			props: {
				client: new QueryClient(),
				component: QuestionnaireFillForm,
				componentProps: {
					questionnaire: {
						...empty,
						file_upload_questions: [
							{
								id: 'file',
								question: 'Your photo',
								is_mandatory: false,
								order: 1,
								allowed_mime_types: [],
								max_file_size: 1000,
								max_files: 1
							}
						]
					},
					onSubmit: vi.fn(),
					onCancel: vi.fn()
				} as unknown as Record<string, unknown>
			}
		});
		const group = screen.getByRole('group', { name: 'Your photo' });
		expect(group).toContainElement(screen.getByRole('button', { name: 'Upload file' }));
	});
});

describe('QuestionnaireFillForm: nested conditions', () => {
	// section question -> dependent section -> question with its own condition -> its follow-up
	const questionnaire: QuestionnaireSchema = {
		...empty,
		sections: [
			{
				id: 's-1',
				name: 'Start',
				order: 1,
				multiple_choice_questions: [
					{ ...mc, id: 'start', question: 'Start?', order: 1, options: options('go', 'stop') }
				]
			},
			{
				id: 's-2',
				name: 'Details',
				order: 2,
				depends_on_option_id: 'go',
				multiple_choice_questions: [
					{ ...mc, id: 'kind', question: 'Kind?', order: 1, options: options('big', 'small') },
					{
						...mc,
						id: 'size',
						question: 'Size?',
						order: 3,
						depends_on_option_id: 'big',
						options: options('huge', 'normal')
					}
				],
				free_text_questions: [
					// Before its parent in order: the page still shows it under the parent.
					{
						id: 'huge-why',
						question: 'Why huge?',
						is_mandatory: true,
						order: 0,
						depends_on_option_id: 'huge'
					},
					{
						id: 'big-why',
						question: 'Why big?',
						is_mandatory: true,
						order: 2,
						depends_on_option_id: 'big'
					},
					{ id: 'last', question: 'Last?', is_mandatory: true, order: 4 }
				]
			}
		]
	};

	it('shows exactly the questions that are asked and sent, in the same order', async () => {
		const answers = new QuestionnaireAnswers(questionnaire);
		const { container } = render(QuestionnaireFillForm, {
			props: { questionnaire, answers, onSubmit: vi.fn(), onCancel: vi.fn() }
		});
		const rendered = (): string[] =>
			[...container.querySelectorAll('[id^="question-"]:not([id$="-label"])')].map((element) =>
				element.id.slice('question-'.length)
			);
		const expectSame = (answered: string[]): void => {
			expect(rendered().filter((id) => !answered.includes(id))).toEqual(
				answers.missingQuestions.map((question) => question.id)
			);
		};

		expectSame([]);
		await fireEvent.click(screen.getByRole('radio', { name: 'go' }));
		expect(rendered()).toEqual(['start', 'kind', 'last']);
		expectSame(['start']);
		await fireEvent.click(screen.getByRole('radio', { name: 'big' }));
		expect(rendered()).toEqual(['start', 'kind', 'big-why', 'size', 'last']);
		expectSame(['start', 'kind']);
		await fireEvent.click(screen.getByRole('radio', { name: 'huge' }));
		expect(rendered()).toEqual(['start', 'kind', 'big-why', 'size', 'huge-why', 'last']);
		expectSame(['start', 'kind', 'size']);

		for (const box of screen.getAllByRole('textbox')) {
			await fireEvent.input(box, { target: { value: 'because' } });
		}
		const payload = answers.buildAnswers();
		const sent = [...payload.multiple_choice_answers, ...payload.free_text_answers].map(
			(answer) => answer.question_id
		);
		expect(sent.sort()).toEqual(rendered().sort());
	});
});
