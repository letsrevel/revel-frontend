import { describe, it, expect } from 'vitest';
import {
	recurringErrorMessage,
	recurringFieldErrors,
	splitRecurringErrors
} from './recurring-wizard-errors';

const GENERIC = recurringErrorMessage(undefined);

describe('recurring wizard errors: list shape', () => {
	const payload = {
		errors: [
			{ loc: ['body', 'event', 'name'], msg: 'Bad name.' },
			{ loc: ['body', 'recurrence', 'weekdays'], msg: 'Bad days.' }
		]
	};

	it('shows the first message and splits by path', () => {
		expect(recurringErrorMessage(payload)).toBe('Bad name.');
		expect(splitRecurringErrors(recurringFieldErrors(payload))).toEqual({
			event: { name: 'Bad name.' },
			recurrence: { weekdays: 'Bad days.' }
		});
	});
});

describe('recurring wizard errors: field map shape', () => {
	const payload = {
		errors: {
			check_in_ends_at: ['Ends too early.'],
			end: ['End before start.'],
			day_of_month: ['Must be between 1 and 31.'],
			__all__: ['A series with this name exists.']
		}
	};

	it('shows every backend message in the banner', () => {
		const message = recurringErrorMessage(payload);
		expect(message).toContain('Ends too early.');
		expect(message).toContain('A series with this name exists.');
		expect(message).not.toBe(GENERIC);
	});

	it('splits event fields from recurrence fields; a non-field error goes to neither', () => {
		expect(splitRecurringErrors(recurringFieldErrors(payload))).toEqual({
			event: { check_in_ends_at: 'Ends too early.', end: 'End before start.' },
			recurrence: { day_of_month: 'Must be between 1 and 31.' }
		});
	});
});

describe('recurring wizard errors: other bodies', () => {
	it('prefers a detail string, else the generic text', () => {
		expect(recurringErrorMessage({ detail: 'Not allowed.' })).toBe('Not allowed.');
		expect(GENERIC).toBeTruthy();
		expect(recurringFieldErrors({ detail: 'Not allowed.' })).toEqual({});
	});
});
