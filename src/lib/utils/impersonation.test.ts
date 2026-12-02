import { describe, it, expect } from 'vitest';
import { isImpersonatedSessionError } from './impersonation';

describe('isImpersonatedSessionError', () => {
	it('is true for the impersonated_session code', () => {
		expect(isImpersonatedSessionError({ detail: 'x', code: 'impersonated_session' })).toBe(true);
	});
	it.each([
		null,
		undefined,
		'impersonated_session',
		42,
		{},
		{ code: 'totp_locked' },
		{ detail: 'impersonated_session' }
	])('is false for %j', (input) => {
		expect(isImpersonatedSessionError(input)).toBe(false);
	});
});
