import { describe, it, expect } from 'vitest';
import {
	audienceBlocksGrant,
	grantAudienceConflict,
	grantsError,
	grantsPayload,
	hasGrant,
	isGrantsField
} from './tier-grants';

describe('audienceBlocksGrant', () => {
	it.each(['members', 'invited_and_members'])('blocks %s', (v) => {
		expect(audienceBlocksGrant(v)).toBe(true);
	});
	it.each(['public', 'invited', 'non_members'])('allows %s', (v) => {
		expect(audienceBlocksGrant(v)).toBe(false);
	});
});

describe('hasGrant', () => {
	it('is true only for a non-empty id', () => {
		expect(hasGrant('abc')).toBe(true);
		expect(hasGrant('')).toBe(false);
		expect(hasGrant(null)).toBe(false);
		expect(hasGrant(undefined)).toBe(false);
	});
});

describe('grantsPayload', () => {
	it('sends the id on create and update', () => {
		expect(grantsPayload('t1', false)).toEqual({ grants_membership_tier_id: 't1' });
		expect(grantsPayload('t1', true)).toEqual({ grants_membership_tier_id: 't1' });
	});
	it('omits on create when empty', () => {
		expect(grantsPayload('', false)).toEqual({});
	});
	it('sends null on update when cleared so the stored grant is removed', () => {
		expect(grantsPayload('', true)).toEqual({ grants_membership_tier_id: null });
	});
});

describe('grantAudienceConflict', () => {
	it('holds only a granting tier with a members-only audience', () => {
		expect(grantAudienceConflict('', 'members')).toBe(false);
		expect(grantAudienceConflict('t1', 'members')).toBe(true);
		expect(grantAudienceConflict('t1', 'invited_and_members')).toBe(true);
		expect(grantAudienceConflict('t1', 'public')).toBe(false);
	});
});
describe('grants field errors', () => {
	it('recognises the model field and the attname', () => {
		expect(isGrantsField('grants_membership_tier')).toBe(true);
		expect(isGrantsField('grants_membership_tier_id')).toBe(true);
		expect(isGrantsField('purchasable_by')).toBe(false);
	});
	it('joins only the grant messages', () => {
		expect(
			grantsError({
				errors: {
					grants_membership_tier: ['Only a temporary tier can be granted by tickets.'],
					max_tickets_per_user: ['other']
				}
			})
		).toBe('Only a temporary tier can be granted by tickets.');
		expect(grantsError(null)).toBe('');
		expect(grantsError({ detail: 'nope' })).toBe('');
	});
});
