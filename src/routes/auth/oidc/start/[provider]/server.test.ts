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
		expect(out.location).toBe(`${API_BASE_URL}/api/auth/oidc/google/start`);
		expect(cookies.set).toHaveBeenCalledTimes(1);
		const [name, value, opts] = cookies.set.mock.calls[0];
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
		expect(a.cookies.set.mock.calls[0][1]).not.toBe(b.cookies.set.mock.calls[0][1]);
	});

	it('forwards only return_url and return_host', async () => {
		const { call } = run(
			'google',
			`?return_url=${encodeURIComponent('/events?a=b')}&return_host=acme.example.org&evil=1&token=x`
		);
		const out = await status(call);
		const u = new URL(out.location as string);
		expect([...u.searchParams.keys()].sort()).toEqual(['return_host', 'return_url']);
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
			expect(out.location).toBe(`${API_BASE_URL}/api/auth/oidc/google/start`);
			expect(cookies.set).not.toHaveBeenCalled();
		}
	);
});
