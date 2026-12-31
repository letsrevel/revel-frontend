import { describe, it, expect } from 'vitest';
import type { QuestionnaireSchema, QuestionnaireFileSchema } from '$lib/api/generated';
import { QuestionnaireAnswers } from './questionnaire-answers.svelte';

const option = (id: string, order: number) => ({ id, option: id, order });
const mc = (id: string, order: number, options: string[], extra: object = {}) => ({
	id,
	question: id,
	is_mandatory: true,
	order,
	allow_multiple_answers: false,
	options: options.map(option),
	...extra
});
const ft = (id: string, order: number, extra: object = {}) => ({
	id,
	question: id,
	is_mandatory: true,
	order,
	...extra
});

/**
 * Page order: section `s1` (s-choice, then under "yes": follow-up and the conditional
 * section, then s-text), then the loose questions.
 */
const QUESTIONNAIRE: QuestionnaireSchema = {
	id: 'q-1',
	name: 'Entry',
	evaluation_mode: 'manual',
	multiple_choice_questions: [
		mc('many', 2, ['a', 'b'], { allow_multiple_answers: true, is_mandatory: false }),
		mc('single-box', 3, ['only'], { is_mandatory: false })
	],
	free_text_questions: [
		ft('loose', 1),
		ft('follow-up', 1, { depends_on_option_id: 'yes' }),
		ft('optional', 4, { is_mandatory: false })
	],
	file_upload_questions: [{ ...ft('file', 5), allowed_mime_types: [] }],
	sections: [
		{
			id: 's1',
			name: 'First',
			order: 1,
			multiple_choice_questions: [mc('s-choice', 1, ['yes', 'no'])],
			free_text_questions: [ft('s-text', 2)]
		},
		{
			id: 's-cond',
			name: 'Conditional',
			order: 2,
			depends_on_option_id: 'yes',
			free_text_questions: [ft('cond-text', 1)]
		}
	]
};

const FILE = { id: 'file-1' } as QuestionnaireFileSchema;

const missingIds = (answers: QuestionnaireAnswers): string[] =>
	answers.missingQuestions.map((q) => q.id);

describe('QuestionnaireAnswers', () => {
	it('lists missing mandatory questions in page order, once, following conditions', () => {
		const answers = new QuestionnaireAnswers(QUESTIONNAIRE);
		expect(missingIds(answers)).toEqual(['s-choice', 's-text', 'loose', 'file']);
		expect(answers.visibleSectionIds.has('s-cond')).toBe(false);

		answers.setMultipleChoice('s-choice', 'yes', true, false);
		expect(missingIds(answers)).toEqual(['follow-up', 'cond-text', 's-text', 'loose', 'file']);
		expect(answers.visibleSectionIds.has('s-cond')).toBe(true);
		expect(answers.visibleQuestionIds.has('follow-up')).toBe(true);
		expect(answers.allRequiredAnswered).toBe(false);
	});

	it('neither lists nor sends a question that the page no longer shows', () => {
		const answers = new QuestionnaireAnswers({
			...QUESTIONNAIRE,
			sections: [],
			file_upload_questions: [],
			multiple_choice_questions: [
				mc('root', 1, ['r1', 'r2']),
				mc('child', 1, ['c1', 'c2'], { depends_on_option_id: 'r1' })
			],
			free_text_questions: [ft('grandchild', 1, { depends_on_option_id: 'c1' })]
		});
		answers.setMultipleChoice('root', 'r1', true, false);
		answers.setMultipleChoice('child', 'c1', true, false);
		expect(missingIds(answers)).toEqual(['grandchild']);
		answers.setFreeText('grandchild', 'withdrawn');
		expect(answers.buildAnswers().free_text_answers).toHaveLength(1);
		answers.setMultipleChoice('root', 'r2', true, false);
		expect(missingIds(answers)).toEqual([]);
		// Not sent either: the person deselected the option above it.
		expect(answers.buildAnswers()).toEqual({
			multiple_choice_answers: [{ question_id: 'root', options_id: ['r2'] }],
			free_text_answers: [],
			file_upload_answers: []
		});
	});

	it('skips a question of a shown section while its own condition is not met', () => {
		const answers = new QuestionnaireAnswers({
			...QUESTIONNAIRE,
			file_upload_questions: [],
			multiple_choice_questions: [mc('root', 1, ['r1', 'r2'])],
			free_text_questions: [],
			sections: [
				{
					id: 's-cond',
					name: 'Conditional',
					order: 1,
					depends_on_option_id: 'r1',
					free_text_questions: [ft('inner', 1, { depends_on_option_id: 'r2' })]
				}
			]
		});
		answers.setMultipleChoice('root', 'r1', true, false);
		expect(missingIds(answers)).toEqual([]);
	});

	it('sets errors on validate and clears the error of a changed question', () => {
		const answers = new QuestionnaireAnswers(QUESTIONNAIRE);
		expect(answers.validate()).toBe(false);
		expect([...answers.errors.keys()]).toEqual(['s-choice', 's-text', 'loose', 'file']);
		answers.setFreeText('loose', 'x');
		expect(answers.errors.has('loose')).toBe(false);
		answers.setMultipleChoice('s-choice', 'no', true, false);
		answers.setFreeText('s-text', 'y');
		answers.setFiles('file', [FILE]);
		expect(answers.validate()).toBe(true);
		expect(answers.errors.size).toBe(0);
	});

	it('does not count blank text as an answer', () => {
		const answers = new QuestionnaireAnswers(QUESTIONNAIRE);
		expect(answers.hasAnswers).toBe(false);
		answers.setFreeText('loose', '   ');
		expect(answers.hasAnswers).toBe(false);
		expect(missingIds(answers)).toContain('loose');
		answers.setFiles('file', [FILE]);
		expect(answers.hasAnswers).toBe(true);
	});

	it('builds only the answers of visible questions, with trimmed text', () => {
		const answers = new QuestionnaireAnswers(QUESTIONNAIRE);
		answers.setMultipleChoice('s-choice', 'yes', true, false);
		answers.setFreeText('cond-text', 'hidden later');
		answers.setMultipleChoice('s-choice', 'no', true, false);
		answers.setFreeText('loose', '  hi  ');
		answers.setFreeText('optional', '  ');
		answers.setFiles('file', [FILE]);
		expect(answers.buildAnswers()).toEqual({
			multiple_choice_answers: [{ question_id: 's-choice', options_id: ['no'] }],
			free_text_answers: [{ question_id: 'loose', answer: 'hi' }],
			file_upload_answers: [{ question_id: 'file', file_ids: ['file-1'] }]
		});
	});

	it('round-trips a snapshot without files', () => {
		const answers = new QuestionnaireAnswers(QUESTIONNAIRE);
		answers.setMultipleChoice('many', 'a', true, true);
		answers.setMultipleChoice('many', 'b', true, true);
		answers.setMultipleChoice('single-box', 'only', true, true);
		answers.setMultipleChoice('single-box', 'only', false, true);
		answers.setFreeText('loose', 'hello');
		answers.setFiles('file', [FILE]);

		const snapshot = answers.snapshot();
		expect(snapshot).toEqual({
			multipleChoice: { many: ['a', 'b'] },
			freeText: { loose: 'hello' }
		});

		const restored = new QuestionnaireAnswers(QUESTIONNAIRE);
		restored.restore(JSON.parse(JSON.stringify(snapshot)));
		expect(restored.snapshot()).toEqual(snapshot);
		expect(restored.fileAnswer('file')).toEqual([]);
	});

	it('drops what the questionnaire no longer takes and cuts long text', () => {
		const answers = new QuestionnaireAnswers(QUESTIONNAIRE);
		answers.restore({
			multipleChoice: {
				gone: ['a'],
				loose: ['a'],
				many: ['a', 'removed', 'a', 'b'],
				's-choice': ['no', 'yes'],
				'single-box': ['removed']
			},
			freeText: { gone: 'x', many: 'x', loose: 'a'.repeat(1001), 'cond-text': 'kept' }
		});
		expect(answers.snapshot()).toEqual({
			multipleChoice: { many: ['a', 'b'], 's-choice': ['no'] },
			freeText: { loose: 'a'.repeat(1000), 'cond-text': 'kept' }
		});
	});

	it.each([
		null,
		undefined,
		'text',
		42,
		[],
		{},
		{ multipleChoice: { many: 'a' }, freeText: {} },
		{ multipleChoice: {}, freeText: { loose: 1 } }
	])('restores nothing from broken input %j', (input) => {
		const answers = new QuestionnaireAnswers(QUESTIONNAIRE);
		answers.setFreeText('loose', 'mine');
		expect(() => answers.restore(input)).not.toThrow();
		expect(answers.snapshot()).toEqual({ multipleChoice: {}, freeText: { loose: 'mine' } });
	});
});
