import { describe, it, expect } from 'vitest';
import {
	isOrgVisibility,
	isOrgVisibilityChangeNotPermitted,
	orgVisibilityChoices,
	parseOrgVisibilityBelowLiveEvents,
	parseOrgVisibilityTooLow
} from './org-visibility-error';

describe('isOrgVisibility', () => {
	it('accepts the four organization values only', () => {
		for (const v of ['public', 'unlisted', 'members-only', 'staff-only']) {
			expect(isOrgVisibility(v)).toBe(true);
		}
		expect(isOrgVisibility('private')).toBe(false);
		expect(isOrgVisibility(1)).toBe(false);
	});
});

describe('parseOrgVisibilityTooLow', () => {
	it('parses a full body', () => {
		expect(
			parseOrgVisibilityTooLow({
				code: 'org_visibility_too_low',
				detail: 'Too low',
				required_min: 'members-only',
				current: 'staff-only',
				allowed: ['members-only', 'public']
			})
		).toEqual({
			requiredMin: 'members-only',
			current: 'staff-only',
			allowed: ['members-only', 'public'],
			canChangeOrg: true,
			detail: 'Too low'
		});
	});

	it('parses a minimal body', () => {
		expect(
			parseOrgVisibilityTooLow({ code: 'org_visibility_too_low', required_min: 'unlisted' })
		).toEqual({ requiredMin: 'unlisted', canChangeOrg: true });
	});

	it('reads can_change_org: only an explicit false disables it', () => {
		const base = { code: 'org_visibility_too_low', required_min: 'unlisted' };
		expect(parseOrgVisibilityTooLow({ ...base, can_change_org: false })?.canChangeOrg).toBe(false);
		expect(parseOrgVisibilityTooLow({ ...base, can_change_org: true })?.canChangeOrg).toBe(true);
		expect(parseOrgVisibilityTooLow({ ...base, can_change_org: 'no' })?.canChangeOrg).toBe(true);
	});

	it('rejects a wrong code, and a missing or invalid required_min', () => {
		expect(parseOrgVisibilityTooLow({ code: 'other', required_min: 'unlisted' })).toBeNull();
		expect(parseOrgVisibilityTooLow({ code: 'org_visibility_too_low' })).toBeNull();
		expect(
			parseOrgVisibilityTooLow({ code: 'org_visibility_too_low', required_min: 'private' })
		).toBeNull();
	});

	it('filters invalid allowed values and drops an empty list', () => {
		const base = { code: 'org_visibility_too_low', required_min: 'unlisted' };
		expect(parseOrgVisibilityTooLow({ ...base, allowed: ['bogus', 'public', 3] })?.allowed).toEqual(
			['public']
		);
		expect(parseOrgVisibilityTooLow({ ...base, allowed: ['bogus'] })).not.toHaveProperty('allowed');
		expect(parseOrgVisibilityTooLow({ ...base, allowed: 'public' })).not.toHaveProperty('allowed');
	});

	it('returns null for junk', () => {
		for (const junk of [null, undefined, 'org_visibility_too_low', [], 42]) {
			expect(parseOrgVisibilityTooLow(junk)).toBeNull();
		}
	});
});

describe('parseOrgVisibilityBelowLiveEvents', () => {
	const ok = { code: 'org_visibility_below_live_events', required_min: 'unlisted' };

	it('parses a valid body', () => {
		expect(parseOrgVisibilityBelowLiveEvents({ ...ok, blocking_events: 3, detail: 'x' })).toEqual({
			requiredMin: 'unlisted',
			blockingEvents: 3,
			detail: 'x'
		});
		expect(parseOrgVisibilityBelowLiveEvents({ ...ok, blocking_events: 0 })?.blockingEvents).toBe(
			0
		);
	});

	it('rejects invalid blocking_events', () => {
		for (const bad of [-1, 1.5, '3', null, undefined, NaN]) {
			expect(parseOrgVisibilityBelowLiveEvents({ ...ok, blocking_events: bad })).toBeNull();
		}
	});

	it('rejects the too_low code and junk', () => {
		expect(
			parseOrgVisibilityBelowLiveEvents({
				code: 'org_visibility_too_low',
				required_min: 'unlisted',
				blocking_events: 1
			})
		).toBeNull();
		expect(parseOrgVisibilityBelowLiveEvents(null)).toBeNull();
		expect(parseOrgVisibilityBelowLiveEvents([])).toBeNull();
	});
});

describe('orgVisibilityChoices', () => {
	it('offers the minimum plus public without an allowed list', () => {
		expect(orgVisibilityChoices('unlisted')).toEqual(['unlisted', 'public']);
		expect(orgVisibilityChoices('members-only')).toEqual(['members-only', 'public']);
		expect(orgVisibilityChoices('public')).toEqual(['public']);
	});

	it('uses the allowed list, ordered most restrictive first', () => {
		expect(orgVisibilityChoices('unlisted', ['public', 'unlisted'])).toEqual([
			'unlisted',
			'public'
		]);
		expect(orgVisibilityChoices('members-only', ['public', 'members-only', 'unlisted'])).toEqual([
			'members-only',
			'unlisted',
			'public'
		]);
	});

	it('ignores an empty allowed list', () => {
		expect(orgVisibilityChoices('unlisted', [])).toEqual(['unlisted', 'public']);
	});
});

describe('isOrgVisibilityChangeNotPermitted', () => {
	it('matches the 403 code only', () => {
		expect(isOrgVisibilityChangeNotPermitted({ code: 'org_visibility_change_not_permitted' })).toBe(
			true
		);
		expect(isOrgVisibilityChangeNotPermitted({ code: 'org_visibility_too_low' })).toBe(false);
		expect(isOrgVisibilityChangeNotPermitted(null)).toBe(false);
		expect(isOrgVisibilityChangeNotPermitted('x')).toBe(false);
	});
});
