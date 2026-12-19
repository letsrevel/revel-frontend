import { describe, it, expect, vi } from 'vitest';

vi.mock('$app/environment', () => ({ dev: false }));

import { API_BASE_URL } from '$lib/config/api';
import { GET } from './+server';

function run(provider: string, search = '', fetchSite: string | null = 'same-origin') {
	const cookies = { set: vi.fn(), get: vi.fn(), delete: vi.fn() };
	const setHeaders = vi.fn();
	const url = `http://localhost:5173/auth/oidc/start/${provider}${search}`;
	const headers: Record<string, string> = fetchSite ? { 'sec-fetch-site': fetchSite } : {};
	const event = {
		params: { provider },
		url: new URL(url),
		request: new Request(url, { headers }),
		cookies,
		setHeaders
	} as unknown as Parameters<typeof GET>[0];
	return { cookies, setHeaders, call: () => GET(event) };
}

type SetCall = [string, string, Record<string, unknown>];

function setCall(cookies: { set: ReturnType<typeof vi.fn> }, name: string): SetCall | undefined {
	return (cookies.set.mock.calls as SetCall[]).find((c) => c[0] === name);
}

async function sha256Hex(value: string): Promise<string> {
	const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
	return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function status(call: () => unknown): Promise<{ status: number; location?: string }> {
	try {
		const res = (await call()) as Response;
		return { status: res.status, location: res.headers.get('location') ?? undefined };
	} catch (err) {
		const e = err as { status?: number; location?: string };
		if (typeof e.status === 'number') return { status: e.status, location: e.location };
		throw err;
	}
}

describe('GET /auth/oidc/start/[provider]', () => {
	it('sets the flow cookie and redirects to the backend start URL', async () => {
		const { cookies, call } = run('google');
		const out = await status(call);
		expect(out.status).toBe(302);
		const target = new URL(out.location as string);
		expect(`${target.origin}${target.pathname}`).toBe(`${API_BASE_URL}/api/auth/oidc/google/start`);
		const [name, value, opts] = setCall(cookies, 'oidc_flow') as SetCall;
		expect(name).toBe('oidc_flow');
		expect(value).toMatch(/^[A-Za-z0-9_-]{16,}$/);
		expect(opts).toEqual({
			httpOnly: true,
			secure: true,
			sameSite: 'lax',
			path: '/auth',
			maxAge: 600
		});
	});

	it('uses a fresh nonce on every start', async () => {
		const a = run('google');
		const b = run('google');
		await status(a.call);
		await status(b.call);
		expect(setCall(a.cookies, 'oidc_flow')?.[1]).not.toBe(setCall(b.cookies, 'oidc_flow')?.[1]);
	});

	it('forwards only return_url and return_host', async () => {
		const { call } = run(
			'google',
			`?return_url=${encodeURIComponent('/events?a=b')}&return_host=acme.example.org&evil=1&token=x`
		);
		const out = await status(call);
		const u = new URL(out.location as string);
		expect([...u.searchParams.keys()].sort()).toEqual([
			'binding_hash',
			'return_host',
			'return_url'
		]);
		expect(u.searchParams.get('return_url')).toBe('/events?a=b');
		expect(u.searchParams.get('return_host')).toBe('acme.example.org');
	});

	it('sends no-store', async () => {
		const { setHeaders, call } = run('google');
		await status(call);
		expect(setHeaders).toHaveBeenCalledWith({ 'Cache-Control': 'no-store' });
	});

	it.each(['bad provider', '../x', 'a/b', '', 'x'.repeat(65), 'é'])(
		'rejects provider %j with 404 and sets no cookie',
		async (provider) => {
			const { cookies, call } = run(provider);
			expect((await status(call)).status).toBe(404);
			expect(cookies.set).not.toHaveBeenCalled();
		}
	);

	it.each([['cross-site'], ['same-site'], ['none'], [null]])(
		'sets no flow cookie when the start is not same-origin (%s), but still redirects',
		async (fetchSite) => {
			const { cookies, call } = run('google', '', fetchSite);
			const out = await status(call);
			expect(out.status).toBe(302);
			expect(new URL(out.location as string).pathname).toBe('/api/auth/oidc/google/start');
			expect(setCall(cookies, 'oidc_flow')).toBeUndefined();
		}
	);
});

describe('GET /auth/oidc/start/[provider] browser binding', () => {
	it('sets the binding cookie with the right name and attributes', async () => {
		const { cookies, call } = run('google');
		await status(call);
		const [name, value, opts] = setCall(cookies, '__Host-oidc_binding') as SetCall;
		expect(name).toBe('__Host-oidc_binding');
		expect(value).toMatch(/^[A-Za-z0-9_-]{43}$/);
		expect(opts).toEqual({
			httpOnly: true,
			secure: true,
			sameSite: 'lax',
			path: '/',
			maxAge: 1200
		});
		expect(opts).not.toHaveProperty('domain');
	});

	it('sends binding_hash = sha256 hex of the cookie value', async () => {
		const { cookies, call } = run('google');
		const out = await status(call);
		const hash = new URL(out.location as string).searchParams.get('binding_hash');
		expect(hash).toMatch(/^[0-9a-f]{64}$/);
		const secret = setCall(cookies, '__Host-oidc_binding')?.[1] as string;
		expect(hash).toBe(await sha256Hex(secret));
	});

	it('uses a different secret on every start', async () => {
		const a = run('google');
		const b = run('google');
		await status(a.call);
		await status(b.call);
		expect(setCall(a.cookies, '__Host-oidc_binding')?.[1]).not.toBe(
			setCall(b.cookies, '__Host-oidc_binding')?.[1]
		);
	});

	it('never puts the secret in the redirect URL', async () => {
		const { cookies, call } = run('google');
		const out = await status(call);
		const secret = setCall(cookies, '__Host-oidc_binding')?.[1] as string;
		expect(out.location).not.toContain(secret);
	});

	it.each([['cross-site'], ['same-site'], ['none'], [null]])(
		'sets the binding cookie and hash also when the start is not same-origin (%s)',
		async (fetchSite) => {
			const { cookies, call } = run('google', '', fetchSite);
			const out = await status(call);
			const secret = setCall(cookies, '__Host-oidc_binding')?.[1] as string;
			expect(secret).toMatch(/^[A-Za-z0-9_-]{43}$/);
			expect(new URL(out.location as string).searchParams.get('binding_hash')).toBe(
				await sha256Hex(secret)
			);
		}
	);

	it('sets no binding cookie for an invalid provider', async () => {
		const { cookies, call } = run('bad provider');
		await status(call);
		expect(setCall(cookies, '__Host-oidc_binding')).toBeUndefined();
		expect(cookies.set).not.toHaveBeenCalled();
	});
});
