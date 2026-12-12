/**
 * Helpers for the FAQ editor (events, series, organizations).
 * Limits mirror the backend (`events/utils/faq.py`).
 */
import type { FaqEntry } from '$lib/api/generated/types.gen';

export const FAQ_MAX_ENTRIES = 50;
export const FAQ_QUESTION_MAX = 200;
export const FAQ_ANSWER_MAX = 2000;

export interface FaqRow {
	/** Stable key for `{#each}` and element ids, local to the session, never persisted. */
	id: number;
	question: string;
	answer: string;
}

let counter = 0;

/** Length in code points, like Python `len` on the backend (`.length` counts UTF-16 units). */
export function textLength(text: string): number {
	return [...text].length;
}

/** Monotonic local id for keying editor rows. */
export function nextFaqRowId(): number {
	return counter++;
}

/** Seed editor rows from saved entries, keeping their order. */
export function entriesToRows(entries: FaqEntry[] | null | undefined): FaqRow[] {
	return (entries ?? []).map((e) => ({
		id: nextFaqRowId(),
		question: e.question,
		answer: e.answer
	}));
}

/** A fresh, empty row. */
export function emptyFaqRow(): FaqRow {
	return { id: nextFaqRowId(), question: '', answer: '' };
}

/**
 * `complete` (persisted): both texts non-empty and within limits.
 * `blank` (ignored): both empty. Anything else is `invalid` (blocks save).
 */
export function faqRowCompleteness(row: FaqRow): 'complete' | 'blank' | 'invalid' {
	const question = row.question.trim();
	const answer = row.answer.trim();
	if (!question && !answer) return 'blank';
	if (
		question &&
		answer &&
		textLength(question) <= FAQ_QUESTION_MAX &&
		textLength(row.answer) <= FAQ_ANSWER_MAX
	)
		return 'complete';
	return 'invalid';
}

/** Complete rows only, in order. The answer keeps its whitespace (it is Markdown). */
export function rowsToEntries(rows: FaqRow[]): FaqEntry[] {
	return rows
		.filter((r) => faqRowCompleteness(r) === 'complete')
		.map((r) => ({ question: r.question.trim(), answer: r.answer }));
}

/** No half-filled or too-long rows, and no more than the maximum number of entries. */
export function faqRowsValid(rows: FaqRow[]): boolean {
	if (rows.some((r) => faqRowCompleteness(r) === 'invalid')) return false;
	return rows.filter((r) => faqRowCompleteness(r) === 'complete').length <= FAQ_MAX_ENTRIES;
}

/** Return a new array with the row at `index` moved by `delta`. No-op at the edges. */
export function moveFaqRow(rows: FaqRow[], index: number, delta: -1 | 1): FaqRow[] {
	const target = index + delta;
	if (index < 0 || index >= rows.length || target < 0 || target >= rows.length) return [...rows];
	const next = [...rows];
	[next[index], next[target]] = [next[target], next[index]];
	return next;
}
