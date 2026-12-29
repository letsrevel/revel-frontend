/**
 * The organizer's checkbox rows (#1610): the form state of an event, a ticket tier or a
 * series template, and its write shape.
 *
 * The server's id of a box is a fingerprint of its text. A text that the organizer did not
 * edit goes back byte for byte: nothing here trims or normalises it on write.
 */
import type { Checkbox } from '$lib/api/generated/types.gen';

export const MAX_CHECKBOXES = 3;
export const MAX_CHECKBOX_TEXT = 10000;

export interface CheckboxRow {
	/** Local only, for the keyed each. Never sent. */
	key: string;
	text: string;
	required: boolean;
}

export type CheckboxRowError = 'blank' | 'tooLong' | 'duplicate';

let nextKey = 0;

export function newCheckboxRow(text = '', required = true): CheckboxRow {
	nextKey += 1;
	return { key: `row-${nextKey}`, text, required };
}

/** Rows from the API shape (or a restored draft). */
export function checkboxRowsFrom(saved: readonly Checkbox[] | null | undefined): CheckboxRow[] {
	return (saved ?? []).map((box) => newCheckboxRow(box.text, box.required ?? true));
}

/** The write shape: no id, no key. */
export function checkboxesPayload(rows: readonly CheckboxRow[]): Checkbox[] {
	return rows.map(({ text, required }) => ({ text, required }));
}

/** One entry per row, null when the row is fine. Texts are compared trimmed. */
export function checkboxRowErrors(
	rows: readonly Pick<CheckboxRow, 'text'>[]
): (CheckboxRowError | null)[] {
	const seen = new Set<string>();
	return rows.map(({ text }) => {
		const trimmed = text.trim();
		if (!trimmed) return 'blank';
		const duplicate = seen.has(trimmed);
		seen.add(trimmed);
		if (trimmed.length > MAX_CHECKBOX_TEXT) return 'tooLong';
		return duplicate ? 'duplicate' : null;
	});
}

export function checkboxesValid(rows: readonly Pick<CheckboxRow, 'text'>[]): boolean {
	return rows.length <= MAX_CHECKBOXES && checkboxRowErrors(rows).every((error) => !error);
}

/** Whether the rows differ from the stored list: text, "required", number or order. */
export function checkboxesChanged(
	rows: readonly CheckboxRow[],
	saved: readonly Checkbox[] | null | undefined
): boolean {
	const stored = saved ?? [];
	return (
		rows.length !== stored.length ||
		rows.some(
			(row, i) => row.text !== stored[i].text || row.required !== (stored[i].required ?? true)
		)
	);
}

/** Whether a value from storage has the write shape (blank texts are work in progress). */
export function isCheckboxList(value: unknown): value is Checkbox[] {
	return (
		Array.isArray(value) &&
		value.length <= MAX_CHECKBOXES &&
		value.every(
			(box: unknown) =>
				typeof box === 'object' &&
				box !== null &&
				'text' in box &&
				typeof box.text === 'string' &&
				'required' in box &&
				typeof box.required === 'boolean'
		)
	);
}
