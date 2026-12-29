import { describe, expect, it } from 'vitest';
import { isCheckboxError } from './api-error-detail';

const body = { detail: 'No', code: 'checkbox_required', checkbox_ids: ['a'] };

describe('isCheckboxError', () => {
	it.each(['checkbox_required', 'checkbox_duplicate', 'checkbox_changed'])('accepts %s', (code) => {
		expect(isCheckboxError({ ...body, code })).toBe(true);
	});

	it.each([
		['null', null],
		['a string', 'checkbox_required'],
		['an unknown code', { ...body, code: 'checkbox_other' }],
		['no code', { detail: 'No', checkbox_ids: [] }],
		['no detail', { code: 'checkbox_changed', checkbox_ids: [] }],
		['no ids', { detail: 'No', code: 'checkbox_changed' }],
		['ids that are not a list', { ...body, checkbox_ids: 'a' }],
		['an id that is not a string', { ...body, checkbox_ids: ['a', 1] }]
	])('rejects %s', (_name, value) => {
		expect(isCheckboxError(value)).toBe(false);
	});
});
