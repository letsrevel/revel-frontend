import { describe, it, expect, vi } from 'vitest';
import type { Cookies } from '@sveltejs/kit';

vi.mock('$app/environment', () => ({ dev: true }));

import { OIDC_BINDING_COOKIE, readOidcBinding, startOidcBinding } from './oidc-binding';

describe('oidc binding in dev', () => {
	it('uses the plain cookie name and no Secure flag', async () => {
		const set = vi.fn();
		await startOidcBinding({ set } as unknown as Cookies);
		expect(OIDC_BINDING_COOKIE).toBe('oidc_binding');
		expect(set).toHaveBeenCalledWith('oidc_binding', expect.stringMatching(/^[A-Za-z0-9_-]{43}$/), {
			httpOnly: true,
			secure: false,
			sameSite: 'lax',
			path: '/',
			maxAge: 1200
		});
	});

	it('reads the value, or null when missing or empty', () => {
		const jar = (v: string | undefined) => ({ get: () => v }) as unknown as Cookies;
		expect(readOidcBinding(jar('abc'))).toBe('abc');
		expect(readOidcBinding(jar(undefined))).toBeNull();
		expect(readOidcBinding(jar(''))).toBeNull();
	});
});
