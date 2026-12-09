import { describe, it, expect } from 'vitest';
import { tierMaxTicketsPayload } from './tier-form-helpers';

// #1410: a tier's "Max Tickets Per User" is a whole positive number or no tier limit.
describe('tierMaxTicketsPayload', () => {
	it.each([
		['', null],
		['0', null],
		['-3', null],
		['abc', null],
		[null, null],
		[undefined, null],
		['4', 4],
		[4, 4]
	])('maps %j to %j', (input, expected) => {
		expect(tierMaxTicketsPayload(input)).toBe(expected);
	});
});
