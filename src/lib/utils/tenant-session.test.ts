import { describe, it, expect } from 'vitest';
import * as m from '$lib/paraglide/messages.js';
import { isTenantSessionError, tenantSessionMessage } from './tenant-session';

describe('isTenantSessionError', () => {
	it('is true for the tenant_session code', () => {
		expect(isTenantSessionError({ detail: 'x', code: 'tenant_session' })).toBe(true);
	});
	it.each([
		null,
		undefined,
		'tenant_session',
		42,
		{},
		{ code: 'impersonated_session' },
		{ detail: 'tenant_session' }
	])('is false for %j', (input) => {
		expect(isTenantSessionError(input)).toBe(false);
	});
});

describe('tenantSessionMessage', () => {
	it('names the platform host when the origin is known', () => {
		const message = tenantSessionMessage('https://letsrevel.io');
		expect(message).toContain('letsrevel.io');
		expect(message).toBe(m['tenantSession.actionUnavailableOn']({ site: 'letsrevel.io' }));
	});

	it('keeps a non-default port in the host', () => {
		expect(tenantSessionMessage('http://localhost:5173')).toContain('localhost:5173');
	});

	it('returns the generic copy when the origin is null or undefined', () => {
		expect(tenantSessionMessage(null)).toBe(m['tenantSession.actionUnavailable']());
		expect(tenantSessionMessage(undefined)).toBe(m['tenantSession.actionUnavailable']());
	});

	it('returns the generic copy for a garbage origin', () => {
		expect(tenantSessionMessage('not a url')).toBe(m['tenantSession.actionUnavailable']());
		expect(tenantSessionMessage('')).toBe(m['tenantSession.actionUnavailable']());
	});
});
