import { describe, it, expect, vi } from 'vitest';

vi.mock('$app/environment', () => ({ dev: false }));

import {
	getClientCookieOptions,
	getRefreshTokenCookieOptions,
	getRememberMeCookieOptions
} from './cookies';

describe('getClientCookieOptions', () => {
	it('is client-readable, secure outside dev, lax, with optional maxAge', () => {
		expect(getClientCookieOptions(60)).toEqual({
			path: '/',
			httpOnly: false,
			secure: true,
			sameSite: 'lax',
			maxAge: 60
		});
		expect(getClientCookieOptions()).not.toHaveProperty('maxAge');
	});
});

describe('refresh and remember_me cookie options by persistence', () => {
	it('persistent lasts 30 days', () => {
		expect(getRefreshTokenCookieOptions('persistent').maxAge).toBe(60 * 60 * 24 * 30);
		expect(getRememberMeCookieOptions('persistent').maxAge).toBe(60 * 60 * 24 * 30);
	});

	it('bounded lasts 24 hours', () => {
		expect(getRefreshTokenCookieOptions('bounded').maxAge).toBe(86400);
		expect(getRememberMeCookieOptions('bounded').maxAge).toBe(86400);
	});

	it('session has no maxAge', () => {
		expect(getRefreshTokenCookieOptions('session')).not.toHaveProperty('maxAge');
		expect(getRememberMeCookieOptions('session')).not.toHaveProperty('maxAge');
	});
});
