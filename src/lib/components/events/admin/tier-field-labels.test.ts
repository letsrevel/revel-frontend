import { describe, it, expect } from 'vitest';
import { tierFieldLabel } from './tier-field-labels';
import * as m from '$lib/paraglide/messages.js';

describe('tierFieldLabel', () => {
	it('labels restricted_to_tiers with the membership tier restriction label', () => {
		expect(tierFieldLabel('restricted_to_tiers')).toBe(
			m['tierForm.field.restricted_to_membership_tiers_ids']()
		);
	});

	it('appends the nested path', () => {
		expect(tierFieldLabel('restricted_to_tiers.0')).toBe(
			`${m['tierForm.field.restricted_to_membership_tiers_ids']()} (0)`
		);
	});

	it('falls back to the raw field name for unknown roots', () => {
		expect(tierFieldLabel('nope')).toBe('nope');
	});
});
