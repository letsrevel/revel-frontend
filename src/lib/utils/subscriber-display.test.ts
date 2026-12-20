import { describe, it, expect } from 'vitest';
import * as m from '$lib/paraglide/messages.js';
import {
	subscriberLabel,
	subscriberSecondaryEmail,
	isAccountless,
	isAccountlessSubscription
} from './subscriber-display';

describe('subscriberLabel', () => {
	it('prefers the trimmed display name', () => {
		expect(subscriberLabel({ user_display_name: '  Ada  ', user_email: 'a@x.io' })).toBe('Ada');
	});
	it('falls back to the email', () => {
		expect(subscriberLabel({ user_display_name: ' ', user_email: 'a@x.io' })).toBe('a@x.io');
		expect(subscriberLabel({ user_display_name: null, user_email: 'a@x.io' })).toBe('a@x.io');
	});
	it('falls back to the No account label, never empty', () => {
		const label = subscriberLabel({ user_display_name: null, user_email: null });
		expect(label).toBe(m['memberRegister.badgeNoAccount']());
		expect(label).not.toBe('');
		expect(subscriberLabel({})).toBe(label);
	});
});

describe('subscriberSecondaryEmail', () => {
	it('returns the email only when it differs from the label', () => {
		expect(subscriberSecondaryEmail({ user_display_name: 'Ada', user_email: 'a@x.io' })).toBe(
			'a@x.io'
		);
		expect(subscriberSecondaryEmail({ user_display_name: null, user_email: 'a@x.io' })).toBeNull();
		expect(subscriberSecondaryEmail({ user_display_name: 'Ada', user_email: null })).toBeNull();
	});
});

describe('isAccountless', () => {
	it('is true only without user_id and with record_id', () => {
		expect(isAccountless({ user_id: null, record_id: 'r1' })).toBe(true);
		expect(isAccountless({ record_id: 'r1' })).toBe(true);
		expect(isAccountless({ user_id: 'u1', record_id: 'r1' })).toBe(false);
		expect(isAccountless({ user_id: null, record_id: null })).toBe(false);
		expect(isAccountless({})).toBe(false);
	});
});

describe('isAccountlessSubscription', () => {
	it('is false when the object has no record_id key', () => {
		expect(isAccountlessSubscription({ user_id: null })).toBe(false);
		expect(isAccountlessSubscription({ user_id: null, record_id: 'r1' })).toBe(true);
	});
});
