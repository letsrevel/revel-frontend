import { describe, it, expect, vi } from 'vitest';
import type { Cookies } from '@sveltejs/kit';
import { establishSession, sessionPersistence } from './session';

function fakeCookies(initial: Record<string, string> = {}) {
	const jar = new Map<string, { value: string; options: Record<string, unknown> }>(
		Object.entries(initial).map(([name, value]) => [name, { value, options: {} }])
	);
	return {
		cookies: {
			get: vi.fn((name: string) => jar.get(name)?.value),
			set: vi.fn((name: string, value: string, options: Record<string, unknown>) => {
				jar.set(name, { value, options });
			}),
			delete: vi.fn((name: string) => {
				jar.delete(name);
			})
		} as unknown as Cookies,
		jar
	};
}

const tokens = { access: 'acc-token', refresh: 'ref-token' };

describe('establishSession', () => {
	it('sets the three auth cookies (persistent when rememberMe)', async () => {
		const { cookies, jar } = fakeCookies();
		establishSession(cookies, tokens, 'persistent');

		expect(jar.get('access_token')?.value).toBe('acc-token');
		expect(jar.get('refresh_token')?.value).toBe('ref-token');
		expect(jar.get('refresh_token')?.options.maxAge).toBe(60 * 60 * 24 * 30);
		expect(jar.get('remember_me')?.value).toBe('true');
	});

	it('uses a 24 hour refresh cookie when bounded', async () => {
		const { cookies, jar } = fakeCookies();
		establishSession(cookies, tokens, 'bounded');

		expect(jar.get('refresh_token')?.options.maxAge).toBe(86400);
		expect(jar.get('remember_me')?.value).toBe('false');
		expect(jar.get('remember_me')?.options.maxAge).toBe(86400);
	});

	it('uses a session refresh cookie when persistence is session', async () => {
		const { cookies, jar } = fakeCookies();
		establishSession(cookies, tokens, 'session');

		expect(jar.get('refresh_token')?.options.maxAge).toBeUndefined();
		expect(jar.get('remember_me')?.value).toBe('false');
	});

	it('never claims a pending invitation: joining always needs a click', async () => {
		const { cookies, jar } = fakeCookies({
			pending_org_token: 'org-tok',
			pending_event_token: 'evt-tok'
		});

		establishSession(cookies, tokens, 'persistent');

		// Nothing is claimed: the pending tokens stay for the join page.
		expect(jar.get('pending_org_token')?.value).toBe('org-tok');
		expect(jar.get('pending_event_token')?.value).toBe('evt-tok');
		expect(jar.has('claim_flash')).toBe(false);
	});
});

describe('sessionPersistence', () => {
	it('is persistent or bounded on the platform host', () => {
		expect(sessionPersistence(true, {})).toBe('persistent');
		expect(sessionPersistence(true, { tenant: null })).toBe('persistent');
		expect(sessionPersistence(false, {})).toBe('bounded');
	});

	it('is always session on a tenant host', () => {
		expect(sessionPersistence(true, { tenant: { slug: 'acme' } })).toBe('session');
		expect(sessionPersistence(false, { tenant: { slug: 'acme' } })).toBe('session');
	});
});
