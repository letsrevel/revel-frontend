import { describe, it, expect } from 'vitest';
import * as m from '$lib/paraglide/messages.js';
import { extractErrorMessage, isAuthError } from './errors';

describe('extractErrorMessage: impersonated sessions', () => {
	const body = { detail: 'Translated backend text.', code: 'impersonated_session' };

	it('returns the impersonation copy for a bare error body, not the detail', () => {
		expect(extractErrorMessage(body)).toBe(m['impersonation.actionUnavailable']());
	});

	it('returns the impersonation copy when the body is wrapped', () => {
		expect(extractErrorMessage({ status: 403, body })).toBe(m['impersonation.actionUnavailable']());
	});

	it('keeps the detail for other 403 bodies', () => {
		expect(extractErrorMessage({ detail: 'Nope.', code: 'other' })).toBe('Nope.');
	});

	it('does not look like an auth error without a status, so the global onError sees it', () => {
		expect(isAuthError(body)).toBe(false);
	});
});

describe('extractErrorMessage: tenant sessions', () => {
	const body = { detail: 'Translated backend text.', code: 'tenant_session' };

	it('returns the tenant-session copy for a bare error body, not the detail', () => {
		const message = extractErrorMessage(body);
		expect(message).toBe(m['tenantSession.actionUnavailable']());
		expect(message).not.toContain('Translated backend text.');
	});

	it('returns the tenant-session copy when the body is wrapped', () => {
		const message = extractErrorMessage({ status: 403, body });
		expect(message).toBe(m['tenantSession.actionUnavailable']());
		expect(message).not.toContain('Translated backend text.');
	});

	it('does not look like an auth error without a status, so the global onError sees it', () => {
		expect(isAuthError(body)).toBe(false);
	});
});
