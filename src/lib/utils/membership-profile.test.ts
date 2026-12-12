import { describe, expect, it } from 'vitest';
import { isMembershipProfileBlock, membershipProfileHref } from './membership-profile';

describe('isMembershipProfileBlock', () => {
	it('is true for a refused verdict that asks for a complete profile', () => {
		expect(
			isMembershipProfileBlock({
				allowed: false,
				organization_id: 'o',
				next_step: 'complete_profile',
				missing_profile_fields: ['pronouns']
			})
		).toBe(true);
	});
	it('is false for other verdicts and flat error bodies', () => {
		expect(
			isMembershipProfileBlock({ allowed: false, organization_id: 'o', next_step: 'reapply' })
		).toBe(false);
		expect(isMembershipProfileBlock({ detail: 'complete_profile' })).toBe(false);
		expect(isMembershipProfileBlock({ next_step: 'complete_profile' })).toBe(false);
		expect(isMembershipProfileBlock(null)).toBe(false);
		expect(isMembershipProfileBlock('complete_profile')).toBe(false);
		// The field list is rendered as labels: a list of non-strings is not one.
		expect(
			isMembershipProfileBlock({
				allowed: false,
				next_step: 'complete_profile',
				missing_profile_fields: [1, { x: 1 }]
			})
		).toBe(false);
	});
});

describe('membershipProfileHref', () => {
	it('sends the membership gate and the return path', () => {
		const url = new URL(membershipProfileHref('/org/acme/membership#tier-1'), 'http://x');
		expect(url.pathname).toBe('/account/profile');
		expect(url.searchParams.get('gate')).toBe('membership_profile');
		expect(url.searchParams.get('redirect')).toBe('/org/acme/membership#tier-1');
	});
	it('drops an off-site return path', () => {
		const url = new URL(membershipProfileHref('https://evil.example/x'), 'http://x');
		expect(url.searchParams.get('redirect')).toBe('/');
	});
	it('omits the return when there is none', () => {
		expect(membershipProfileHref(null)).toBe('/account/profile?gate=membership_profile');
	});
});
