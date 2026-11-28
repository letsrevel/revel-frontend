import { describe, it, expect } from 'vitest';
import { membersOnlyEventUnreachable } from './event';

const NOW = new Date('2026-06-01T12:00:00Z');
const base = {
	event_type: 'members-only',
	accept_membership_requests: false,
	status: 'open',
	start: '2026-07-01T10:00:00Z',
	end: '2026-07-01T14:00:00Z',
	now: NOW
};

describe('B3 membersOnlyEventUnreachable', () => {
	it('fires as Info for a members-only event without membership requests', () => {
		const w = membersOnlyEventUnreachable(base);
		expect(w?.id).toBe('B3');
		expect(w?.level).toBe('info');
		expect(w?.message()).toContain('Non-members cannot become members');
	});
	it('is silent when the organization accepts membership requests', () => {
		expect(membersOnlyEventUnreachable({ ...base, accept_membership_requests: true })).toBeNull();
	});
	it('is silent for public and private event types', () => {
		expect(membersOnlyEventUnreachable({ ...base, event_type: 'public' })).toBeNull();
		expect(membersOnlyEventUnreachable({ ...base, event_type: 'private' })).toBeNull();
	});
	it('is silent for a cancelled event', () => {
		expect(membersOnlyEventUnreachable({ ...base, status: 'cancelled' })).toBeNull();
	});
	it('is silent for a past event, by end or by start without an end', () => {
		const past = { start: '2026-05-01T10:00:00Z', end: '2026-05-01T14:00:00Z' };
		expect(membersOnlyEventUnreachable({ ...base, ...past })).toBeNull();
		expect(membersOnlyEventUnreachable({ ...base, start: past.start, end: null })).toBeNull();
	});
	it('fires for an event that started but has not ended', () => {
		const running = { start: '2026-05-31T10:00:00Z', end: '2026-06-02T10:00:00Z' };
		expect(membersOnlyEventUnreachable({ ...base, ...running })).not.toBeNull();
	});
	it('fires when no date is known (new event)', () => {
		expect(membersOnlyEventUnreachable({ ...base, start: null, end: null })).not.toBeNull();
	});
});
