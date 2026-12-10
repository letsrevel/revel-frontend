import { describe, it, expect } from 'vitest';
import { nestedEventReturnUrl, tierIdFromReturnUrl } from './questionnaire-join';

describe('tierIdFromReturnUrl', () => {
	it('reads the id from a tier anchor', () => {
		expect(tierIdFromReturnUrl('/org/acme/membership#tier-t1')).toBe('t1');
	});

	it('reads the anchor when a query string comes first', () => {
		expect(tierIdFromReturnUrl('/org/acme/membership?returnUrl=%2Fevents%2Fx#tier-abc-123')).toBe(
			'abc-123'
		);
	});

	it('returns null without a hash, with another hash, or with an empty id', () => {
		expect(tierIdFromReturnUrl('/org/acme/membership')).toBeNull();
		expect(tierIdFromReturnUrl('/org/acme/membership#plans')).toBeNull();
		expect(tierIdFromReturnUrl('/org/acme/membership#tier-')).toBeNull();
		expect(tierIdFromReturnUrl(null)).toBeNull();
		expect(tierIdFromReturnUrl(undefined)).toBeNull();
		expect(tierIdFromReturnUrl('')).toBeNull();
	});

	it('returns null for a malformed escape', () => {
		expect(tierIdFromReturnUrl('/org/acme/membership#tier-%E0%A4%A')).toBeNull();
	});
});

describe('nestedEventReturnUrl', () => {
	it('reads the event the membership page carries', () => {
		expect(
			nestedEventReturnUrl(
				`/org/acme/membership?returnUrl=${encodeURIComponent('/events/acme/gala')}#tier-t1`
			)
		).toBe('/events/acme/gala');
	});
	it('ignores a nested target that is not an event page', () => {
		expect(
			nestedEventReturnUrl(`/org/acme/membership?returnUrl=${encodeURIComponent('/dashboard')}`)
		).toBeNull();
	});
	it('ignores an unsafe nested target', () => {
		expect(
			nestedEventReturnUrl(
				`/org/acme/membership?returnUrl=${encodeURIComponent('//evil.example/events/x')}`
			)
		).toBeNull();
	});
	it('ignores a "?" inside the fragment', () => {
		expect(
			nestedEventReturnUrl(
				`/org/acme/membership#tier-t1?returnUrl=${encodeURIComponent('/events/x')}`
			)
		).toBeNull();
	});
	it('is null without a query', () => {
		expect(nestedEventReturnUrl('/org/acme/membership#tier-t1')).toBeNull();
		expect(nestedEventReturnUrl(null)).toBeNull();
	});
});
