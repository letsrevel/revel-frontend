import { describe, expect, it } from 'vitest';
import type { CheckboxSchema } from '$lib/api/generated/types.gen';
import {
	CheckboxRefusedError,
	LONG_CHECKBOX_TEXT_LIMIT,
	buildCheckboxAnswers,
	checkboxRefusalAction,
	isLongCheckboxText,
	keepTicksFor,
	missingRequired
} from './checkbox-answers';

const boxes: CheckboxSchema[] = [
	{ id: 'rules', text: 'House rules', required: true },
	{ id: 'photo', text: 'Photos are fine', required: false },
	{ id: 'age', text: 'I am an adult', required: true }
];

describe('buildCheckboxAnswers', () => {
	it('sends one entry per box, in display order, false when not ticked', () => {
		expect(buildCheckboxAnswers(boxes, { age: true, gone: true })).toEqual([
			{ id: 'rules', accepted: false },
			{ id: 'photo', accepted: false },
			{ id: 'age', accepted: true }
		]);
	});

	it('is empty without boxes', () => {
		expect(buildCheckboxAnswers(undefined, { a: true })).toEqual([]);
		expect(buildCheckboxAnswers([], { a: true })).toEqual([]);
	});
});

describe('missingRequired', () => {
	it('names the unticked required boxes only', () => {
		expect(missingRequired(boxes, {})).toEqual(['rules', 'age']);
		expect(missingRequired(boxes, { rules: true, age: false })).toEqual(['age']);
		expect(missingRequired(undefined, {})).toEqual([]);
	});
});

describe('keepTicksFor', () => {
	it('drops ticks of texts that are gone and never adds one', () => {
		expect(keepTicksFor(boxes, { rules: true, old: true, photo: false })).toEqual({
			rules: true,
			photo: false
		});
		expect(keepTicksFor(boxes, {})).toEqual({});
		expect(keepTicksFor(undefined, { rules: true })).toEqual({});
	});
});

describe('isLongCheckboxText', () => {
	it('is short exactly at the limit and long one character above it', () => {
		expect(LONG_CHECKBOX_TEXT_LIMIT).toBe(300);
		expect(isLongCheckboxText('a'.repeat(300))).toBe(false);
		expect(isLongCheckboxText('a'.repeat(301))).toBe(true);
	});

	it.each([
		['one line', 'I accept the [rules](https://example.com/rules).'],
		['a single line break', 'first\nsecond'],
		['a trailing blank line', 'first\n\n'],
		['two empty lines from the editor', 'I agree.\n\n\n\n&nbsp;'],
		['a raw link', '<a href="/rules">rules</a> apply']
	])('is short for %s', (_name, text) => {
		expect(isLongCheckboxText(text)).toBe(false);
	});

	it.each([
		['two paragraphs', 'first\n\nsecond'],
		['a list', '- one'],
		['a list after text', 'text\n- one'],
		['a numbered list', '1. one'],
		['a heading', '# Rules'],
		['a table', '| a |\n| - |\n| b |'],
		['a quote', '> quoted'],
		['a fenced code block', '```\ncode\n```'],
		['an indented code block', '    code']
	])('is long for %s', (_name, text) => {
		expect(isLongCheckboxText(text)).toBe(true);
	});
});

describe('checkboxRefusalAction', () => {
	const refusal = (code: CheckboxRefusedError['code'], ids: string[]): CheckboxRefusedError =>
		new CheckboxRefusedError({ detail: 'Refused', code, checkbox_ids: ids });

	it('carries the server text, the code, the ids and the body', () => {
		const error = refusal('checkbox_required', ['rules']);
		expect(error).toBeInstanceOf(Error);
		expect(error.message).toBe('Refused');
		expect(error.code).toBe('checkbox_required');
		expect(error.checkboxIds).toEqual(['rules']);
		expect(error.cause).toEqual({
			detail: 'Refused',
			code: 'checkbox_required',
			checkbox_ids: ['rules']
		});
	});

	it.each([
		['checkbox_changed', ['rules'], 'reload-untick'],
		['checkbox_required', ['rules', 'age'], 'mark'],
		['checkbox_required', ['rules', 'unknown'], 'reload-keep'],
		['checkbox_required', ['photo'], 'reload-keep'],
		['checkbox_required', [], 'reload-keep'],
		['checkbox_duplicate', ['rules'], 'show']
	] as const)('%s %j gives %s', (code, ids, action) => {
		expect(checkboxRefusalAction(refusal(code, [...ids]), boxes)).toBe(action);
	});

	it('loads again when the same text is optional in one of the two places', () => {
		const eventAndTier = [
			{ id: 'rules', text: 'I accept the rules', required: false },
			{ id: 'rules', text: 'I accept the rules', required: true }
		];
		expect(checkboxRefusalAction(refusal('checkbox_required', ['rules']), eventAndTier)).toBe(
			'reload-keep'
		);
	});
});
