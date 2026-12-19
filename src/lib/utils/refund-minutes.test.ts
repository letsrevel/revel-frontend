import { describe, it, expect } from 'vitest';
import { bracketMinutes, deadlineMinutes } from './refund-minutes';

describe('bracketMinutes', () => {
	it('uses minutes when present, even if hours disagree', () => {
		expect(
			bracketMinutes({ minutes_before_event: 90, hours_before_event: 1, refund_percentage: '50' })
		).toBe(90);
	});

	it('falls back to hours * 60 for rows stored before minutes existed', () => {
		expect(bracketMinutes({ hours_before_event: 24, refund_percentage: '50' })).toBe(1_440);
	});
});

describe('deadlineMinutes', () => {
	it('uses minutes when present', () => {
		expect(
			deadlineMinutes({ cancellation_deadline_minutes: 90, cancellation_deadline_hours: 1 })
		).toBe(90);
	});

	it('falls back to hours * 60', () => {
		expect(deadlineMinutes({ cancellation_deadline_hours: 24 })).toBe(1_440);
	});

	it('returns null when there is no deadline', () => {
		expect(
			deadlineMinutes({ cancellation_deadline_minutes: null, cancellation_deadline_hours: null })
		).toBeNull();
	});
});
