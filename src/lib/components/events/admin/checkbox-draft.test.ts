import { describe, it, expect } from 'vitest';
import {
	checkboxRowErrors,
	checkboxRowsFrom,
	checkboxesChanged,
	checkboxesPayload,
	checkboxesValid,
	newCheckboxRow,
	MAX_CHECKBOX_TEXT
} from './checkbox-draft';

const rows = (...texts: string[]) => texts.map((text) => newCheckboxRow(text));

describe('checkbox rows', () => {
	const stored = [{ id: 'a', text: '  Rules\n\n', required: false }];

	it('sends a stored text back byte for byte, without id and key', () => {
		expect(checkboxesPayload(checkboxRowsFrom(stored))).toEqual([
			{ text: '  Rules\n\n', required: false }
		]);
	});

	it('gives each row its own key and requires a new row by default', () => {
		const [a, b] = rows('x', 'x');
		expect(a.key).not.toBe(b.key);
		expect(newCheckboxRow().required).toBe(true);
	});

	it('flags a blank row, also one of only spaces', () => {
		expect(checkboxRowErrors(rows('', ' \n '))).toEqual(['blank', 'blank']);
	});

	it('accepts the limit and refuses one character more', () => {
		expect(checkboxRowErrors(rows('a'.repeat(MAX_CHECKBOX_TEXT)))).toEqual([null]);
		expect(checkboxRowErrors(rows('a'.repeat(MAX_CHECKBOX_TEXT + 1)))).toEqual(['tooLong']);
	});

	it('flags the later of two texts that match after trim', () => {
		expect(checkboxRowErrors(rows('Rules', 'Photos', ' Rules '))).toEqual([
			null,
			null,
			'duplicate'
		]);
	});

	it('is valid up to three rows', () => {
		expect(checkboxesValid(rows('a', 'b', 'c'))).toBe(true);
		expect(checkboxesValid(rows('a', 'b', 'c', 'd'))).toBe(false);
		expect(checkboxesValid(rows(''))).toBe(false);
	});

	it('sees a change of text, "required", order and length, and nothing else', () => {
		const saved = [
			{ text: 'a', required: true },
			{ text: 'b', required: false }
		];
		const loaded = checkboxRowsFrom(saved);
		expect(checkboxesChanged(loaded, saved)).toBe(false);
		expect(checkboxesChanged([loaded[1], loaded[0]], saved)).toBe(true);
		expect(checkboxesChanged([loaded[0]], saved)).toBe(true);
		expect(checkboxesChanged([{ ...loaded[0], text: 'a ' }, loaded[1]], saved)).toBe(true);
		expect(checkboxesChanged([{ ...loaded[0], required: false }, loaded[1]], saved)).toBe(true);
		expect(checkboxesChanged([], undefined)).toBe(false);
	});
});
