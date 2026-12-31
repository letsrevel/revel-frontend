/**
 * The answers to one questionnaire and the rules about them. `QuestionnaireFillForm`
 * makes its own instance; a parent can own one to keep, save and restore the answers.
 */
import { SvelteMap, SvelteSet } from 'svelte/reactivity';
import { z } from 'zod';
import * as m from '$lib/paraglide/messages.js';
import type {
	QuestionnaireFileSchema,
	QuestionnaireSchema,
	QuestionnaireSubmissionSchema
} from '$lib/api/generated';
import {
	flattenQuestionnaire,
	getQuestionsForOption,
	getSectionsForOption,
	getVisibleQuestionIds,
	getVisibleSectionIds,
	type ConditionalQuestion,
	type FlattenedQuestionnaire
} from '$lib/utils/conditional-questions';

export const FREE_TEXT_MAX_LENGTH = 1000;

/** Checkboxes: for multiple answers OR single option (single option = yes/no choice). */
export function usesCheckboxes(question: ConditionalQuestion): boolean {
	return !!question.allow_multiple_answers || (question.options?.length || 0) <= 1;
}

export type QuestionnaireAnswerPayload = Required<
	Pick<
		QuestionnaireSubmissionSchema,
		'multiple_choice_answers' | 'free_text_answers' | 'file_upload_answers'
	>
>;

const snapshotSchema = z.object({
	multipleChoice: z.record(z.string(), z.array(z.string())),
	freeText: z.record(z.string(), z.string())
});

/** JSON-safe. Files are left out on purpose: they belong to an account. */
export type QuestionnaireAnswersSnapshot = z.infer<typeof snapshotSchema>;

export class QuestionnaireAnswers {
	readonly #source: () => QuestionnaireSchema;
	readonly #multipleChoice = new SvelteMap<string, string[]>();
	readonly #freeText = new SvelteMap<string, string>();
	readonly #files = new SvelteMap<string, QuestionnaireFileSchema[]>();
	readonly #errors = new SvelteMap<string, string>();

	/** Pass a getter when the schema can change under the same instance. */
	constructor(questionnaire: QuestionnaireSchema | (() => QuestionnaireSchema)) {
		this.#source = typeof questionnaire === 'function' ? questionnaire : () => questionnaire;
	}

	readonly #flattened: FlattenedQuestionnaire = $derived.by(() =>
		flattenQuestionnaire(this.#source())
	);

	readonly #selectedOptionIds = $derived.by(() => {
		const ids = new SvelteSet<string>();
		for (const optionIds of this.#multipleChoice.values()) {
			for (const id of optionIds) ids.add(id);
		}
		return ids;
	});

	readonly #visibleQuestionIds = $derived.by(() =>
		getVisibleQuestionIds(this.#flattened, this.#selectedOptionIds)
	);

	readonly #visibleSectionIds = $derived.by(() =>
		getVisibleSectionIds(this.#flattened, this.#selectedOptionIds)
	);

	/**
	 * The visible questions in the order of the page. It follows the form's markup:
	 * sections first, then loose questions, and the dependents of an option right
	 * under that option. A question that the page does not show is not listed, so
	 * it can never block the form.
	 */
	readonly #displayedQuestions = $derived.by(() => {
		const flattened = this.#flattened;
		const found = new SvelteMap<string, ConditionalQuestion>();
		const byOrder = <T extends { order: number }>(items: T[]): T[] =>
			[...items].sort((a, b) => a.order - b.order);

		const visit = (question: ConditionalQuestion): void => {
			if (!this.#visibleQuestionIds.has(question.id) || found.has(question.id)) return;
			found.set(question.id, question);
			if (question.type !== 'multiple_choice') return;
			for (const option of question.options ?? []) {
				if (!this.isOptionSelected(question.id, option.id)) continue;
				byOrder(getQuestionsForOption(flattened, option.id)).forEach(visit);
				for (const section of byOrder(getSectionsForOption(flattened, option.id))) {
					byOrder(section.questions.filter((q) => !q.depends_on_option_id)).forEach(visit);
				}
			}
		};

		for (const section of byOrder(flattened.sections)) {
			byOrder(section.questions.filter((q) => !q.depends_on_option_id)).forEach(visit);
		}
		byOrder(flattened.topLevelQuestions).forEach(visit);
		return [...found.values()];
	});

	readonly #missingQuestions = $derived.by(() =>
		this.#displayedQuestions.filter((q) => q.is_mandatory && !this.#isAnswered(q))
	);

	get flattened(): FlattenedQuestionnaire {
		return this.#flattened;
	}

	get visibleQuestionIds(): ReadonlySet<string> {
		return this.#visibleQuestionIds;
	}

	get visibleSectionIds(): ReadonlySet<string> {
		return this.#visibleSectionIds;
	}

	get missingQuestions(): readonly ConditionalQuestion[] {
		return this.#missingQuestions;
	}

	get allRequiredAnswered(): boolean {
		return this.#missingQuestions.length === 0;
	}

	get errors(): ReadonlyMap<string, string> {
		return this.#errors;
	}

	get hasAnswers(): boolean {
		return (
			[...this.#multipleChoice.values()].some((ids) => ids.length > 0) ||
			[...this.#freeText.values()].some((text) => text.trim().length > 0) ||
			[...this.#files.values()].some((files) => files.length > 0)
		);
	}

	multipleChoiceAnswer(questionId: string): readonly string[] {
		return this.#multipleChoice.get(questionId) ?? [];
	}

	freeTextAnswer(questionId: string): string {
		return this.#freeText.get(questionId) ?? '';
	}

	fileAnswer(questionId: string): QuestionnaireFileSchema[] {
		return this.#files.get(questionId) ?? [];
	}

	isOptionSelected(questionId: string, optionId: string): boolean {
		return this.multipleChoiceAnswer(questionId).includes(optionId);
	}

	setMultipleChoice(
		questionId: string,
		optionId: string,
		checked: boolean,
		allowMultiple: boolean
	): void {
		const current = this.#multipleChoice.get(questionId) ?? [];
		if (!allowMultiple) {
			this.#multipleChoice.set(questionId, [optionId]);
		} else if (checked) {
			this.#multipleChoice.set(questionId, [...current, optionId]);
		} else {
			this.#multipleChoice.set(
				questionId,
				current.filter((id) => id !== optionId)
			);
		}
		this.#errors.delete(questionId);
	}

	setFreeText(questionId: string, value: string): void {
		this.#freeText.set(questionId, value);
		this.#errors.delete(questionId);
	}

	setFiles(questionId: string, files: QuestionnaireFileSchema[]): void {
		this.#files.set(questionId, files);
		this.#errors.delete(questionId);
	}

	/** Sets an error on each missing question. Returns true when none is missing. */
	validate(): boolean {
		this.#errors.clear();
		for (const q of this.#missingQuestions) {
			this.#errors.set(q.id, m['questionnaireSubmissionPage.validation_required']());
		}
		return this.#missingQuestions.length === 0;
	}

	/**
	 * Only answers to questions that the page shows are sent. An answer below an
	 * option that was deselected is withdrawn, at any depth.
	 */
	buildAnswers(): QuestionnaireAnswerPayload {
		const visible = new SvelteSet(this.#displayedQuestions.map((q) => q.id));
		return {
			multiple_choice_answers: [...this.#multipleChoice]
				.filter(([questionId]) => visible.has(questionId))
				.map(([question_id, options_id]) => ({ question_id, options_id })),
			free_text_answers: [...this.#freeText]
				.filter(([questionId, answer]) => visible.has(questionId) && answer.trim().length > 0)
				.map(([question_id, answer]) => ({ question_id, answer: answer.trim() })),
			file_upload_answers: [...this.#files]
				.filter(([questionId, files]) => visible.has(questionId) && files.length > 0)
				.map(([question_id, files]) => ({ question_id, file_ids: files.map((f) => f.id) }))
		};
	}

	/** Keeps the answers to hidden questions too, so that they come back with their option. */
	snapshot(): QuestionnaireAnswersSnapshot {
		return {
			multipleChoice: Object.fromEntries(
				[...this.#multipleChoice]
					.filter(([, ids]) => ids.length > 0)
					.map(([questionId, ids]) => [questionId, [...ids]])
			),
			freeText: Object.fromEntries([...this.#freeText].filter(([, text]) => text.length > 0))
		};
	}

	/**
	 * Replaces the choice and text answers with a saved snapshot. The input comes from
	 * storage and the questionnaire can have changed since, so nothing is trusted.
	 */
	restore(value: unknown): void {
		const parsed = snapshotSchema.safeParse(value);
		if (!parsed.success) return;

		const questions = this.#allQuestions();
		this.#multipleChoice.clear();
		this.#freeText.clear();
		this.#errors.clear();

		for (const [questionId, optionIds] of Object.entries(parsed.data.multipleChoice)) {
			const question = questions.get(questionId);
			if (question?.type !== 'multiple_choice') continue;
			const known = new SvelteSet(question.options?.map((option) => option.id));
			const kept = [...new SvelteSet(optionIds)].filter((id) => known.has(id));
			if (kept.length === 0) continue;
			this.#multipleChoice.set(questionId, usesCheckboxes(question) ? kept : kept.slice(0, 1));
		}

		for (const [questionId, text] of Object.entries(parsed.data.freeText)) {
			if (questions.get(questionId)?.type !== 'free_text' || text.length === 0) continue;
			this.#freeText.set(questionId, text.slice(0, FREE_TEXT_MAX_LENGTH));
		}
	}

	#isAnswered(question: ConditionalQuestion): boolean {
		if (question.type === 'multiple_choice') {
			return this.multipleChoiceAnswer(question.id).length > 0;
		}
		if (question.type === 'free_text') {
			return this.freeTextAnswer(question.id).trim().length > 0;
		}
		return this.fileAnswer(question.id).length > 0;
	}

	/** Every question of the schema, shown or not. */
	#allQuestions(): Map<string, ConditionalQuestion> {
		const flattened = this.#flattened;
		const all = [
			...flattened.topLevelQuestions,
			...flattened.sections.flatMap((section) => section.questions),
			...[...flattened.optionDependencies.values()].flat(),
			...[...flattened.sectionDependencies.values()].flat().flatMap((section) => section.questions)
		];
		return new SvelteMap(all.map((question) => [question.id, question]));
	}
}
