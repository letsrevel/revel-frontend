/**
 * Pure helpers for the organizer-defined checkboxes that a buyer answers
 * (backend #2071). A box id is a fingerprint of its text: a changed text has a
 * new id, so a tick can never move to a text that the buyer did not see.
 */
import { Marked } from 'marked';
import type {
	CheckboxAnswerInput,
	CheckboxErrorCode,
	CheckboxErrorSchema,
	CheckboxSchema
} from '$lib/api/generated/types.gen';

/** Box id to tick. A missing id is not ticked. */
export type CheckboxTicks = Record<string, boolean>;

/** A text with more characters than this goes in a scroll box. */
export const LONG_CHECKBOX_TEXT_LIMIT = 300;

const blockLexer = new Marked({ breaks: true, gfm: true });

function isTicked(ticks: CheckboxTicks, id: string): boolean {
	return ticks[id] === true;
}

/** One entry for every box shown, also an unticked one, in display order. */
export function buildCheckboxAnswers(
	boxes: CheckboxSchema[] | undefined,
	ticks: CheckboxTicks
): CheckboxAnswerInput[] {
	return (boxes ?? []).map((box) => ({ id: box.id, accepted: isTicked(ticks, box.id) }));
}

/** Ids of the required boxes without a tick, in display order. */
export function missingRequired(
	boxes: CheckboxSchema[] | undefined,
	ticks: CheckboxTicks
): string[] {
	return (boxes ?? [])
		.filter((box) => box.required && !isTicked(ticks, box.id))
		.map((box) => box.id);
}

/** The ticks whose box is still there (after a reload). Never adds one. */
export function keepTicksFor(
	boxes: CheckboxSchema[] | undefined,
	ticks: CheckboxTicks
): CheckboxTicks {
	const ids = new Set((boxes ?? []).map((box) => box.id));
	return Object.fromEntries(Object.entries(ticks).filter(([id]) => ids.has(id)));
}

/** The editor saves an empty line as a paragraph that holds only `&nbsp;`. */
function isBlankParagraph(token: { type: string; raw: string }): boolean {
	return token.type === 'paragraph' && token.raw.replace(/&nbsp;|\u00a0/g, '').trim() === '';
}

/**
 * Is this text too long to be the label of its checkbox? True above the
 * character limit, or when the markdown is more than one plain paragraph (a
 * second paragraph, a list, a heading, a table, a quote or a code block).
 */
export function isLongCheckboxText(text: string): boolean {
	if (text.trim().length > LONG_CHECKBOX_TEXT_LIMIT) return true;
	const blocks = blockLexer
		.lexer(text)
		.filter((token) => token.type !== 'space' && !isBlankParagraph(token));
	return blocks.length > 1 || blocks.some((block) => block.type !== 'paragraph');
}

/** A purchase or RSVP that the backend refused because of its answers. */
export class CheckboxRefusedError extends Error {
	readonly code: CheckboxErrorCode;
	readonly checkboxIds: string[];

	constructor(body: CheckboxErrorSchema) {
		super(body.detail, { cause: body });
		this.name = 'CheckboxRefusedError';
		this.code = body.code;
		this.checkboxIds = body.checkbox_ids;
	}
}

/**
 * - `mark`: mark the boxes that the error names.
 * - `reload-keep`: load the boxes again and keep the ticks of unchanged texts.
 * - `reload-untick`: load the boxes again and untick all.
 * - `show`: show the server text.
 */
export type CheckboxRefusalAction = 'mark' | 'reload-keep' | 'reload-untick' | 'show';

export function checkboxRefusalAction(
	error: Pick<CheckboxRefusedError, 'code' | 'checkboxIds'>,
	shownBoxes: CheckboxSchema[] | undefined
): CheckboxRefusalAction {
	if (error.code === 'checkbox_changed') return 'reload-untick';
	if (error.code !== 'checkbox_required') return 'show';
	// An event and a tier can show the same text, so the same id, and only one of
	// them as required here. Then the other one changed: this page is out of date.
	const isRequiredHere = (id: string): boolean => {
		const same = (shownBoxes ?? []).filter((box) => box.id === id);
		return same.length > 0 && same.every((box) => box.required);
	};
	// No id to mark means that this page does not know what is missing.
	const canMark = error.checkboxIds.length > 0 && error.checkboxIds.every(isRequiredHere);
	return canMark ? 'mark' : 'reload-keep';
}
