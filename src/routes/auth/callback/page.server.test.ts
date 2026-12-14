import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('$lib/api/client', () => ({
	authOidcExchange: vi.fn(),
	authObtainTokenWithOtp: vi.fn()
}));
vi.mock('$lib/server/session', async (importOriginal) => ({
	...(await importOriginal<typeof import('$lib/server/session')>()),
	establishSession: vi.fn().mockResolvedValue({})
}));
vi.mock('$lib/server/logger', () => ({
	log: { debug: vi.fn(), warning: vi.fn(), error: vi.fn() }
}));

import { authOidcExchange, authObtainTokenWithOtp } from '$lib/api/client';
import { log } from '$lib/server/logger';
import { establishSession } from '$lib/server/session';
import { load, actions } from './+page.server';

const mockedExchange = vi.mocked(authOidcExchange);

function loadArgs(search: string, tenant?: unknown) {
	return {
		locals: { tenant },
		url: new URL(`http://localhost:5173/auth/callback${search}`),
		cookies: { set: vi.fn(), get: vi.fn(), delete: vi.fn() },
		fetch: vi.fn()
	} as unknown as Parameters<typeof load>[0];
}

/** Run load and return the thrown redirect. */
async function loadRedirect(
	search: string,
	tenant?: unknown
): Promise<{ status: number; location: string }> {
	try {
		await load(loadArgs(search, tenant));
	} catch (err) {
		const redirect = err as { status?: number; location?: string };
		if (typeof redirect.status === 'number' && typeof redirect.location === 'string') {
			return { status: redirect.status, location: redirect.location };
		}
		throw err;
	}
	throw new Error('load() did not redirect');
}

beforeEach(() => {
	mockedExchange.mockReset();
	vi.mocked(establishSession).mockClear();
	vi.mocked(establishSession).mockResolvedValue({});
});

describe('/auth/callback load', () => {
	it('redirects to the login error page when the token is missing', async () => {
		expect(await loadRedirect('')).toEqual({ status: 303, location: '/login?error=oidc_state' });
		expect(mockedExchange).not.toHaveBeenCalled();
	});

	it('redirects to the login error page when the exchange is rejected (401)', async () => {
		mockedExchange.mockResolvedValue({
			data: undefined,
			error: { detail: 'invalid' },
			response: { ok: false, status: 401 }
		} as never);

		expect(await loadRedirect('?token=used')).toEqual({
			status: 303,
			location: '/login?error=oidc_state'
		});
		expect(establishSession).not.toHaveBeenCalled();
	});

	it('establishes a persistent session and redirects to return_url', async () => {
		mockedExchange.mockResolvedValue({
			data: { username: 'u', access: 'acc', refresh: 'ref', return_url: '/events' },
			error: undefined,
			response: { ok: true, status: 200 }
		} as never);

		const redirect = await loadRedirect('?token=good');

		expect(mockedExchange).toHaveBeenCalledWith(
			expect.objectContaining({ body: { token: 'good' } })
		);
		expect(establishSession).toHaveBeenCalledWith(
			expect.anything(),
			{ access: 'acc', refresh: 'ref' },
			true,
			expect.anything()
		);
		expect(redirect).toEqual({ status: 303, location: '/events' });
	});

	it('never persists the session on a tenant host', async () => {
		mockedExchange.mockResolvedValue({
			data: { username: 'u', access: 'acc', refresh: 'ref', return_url: '/events' },
			error: undefined,
			response: { ok: true, status: 200 }
		} as never);

		await loadRedirect('?token=good', { slug: 'acme' });

		expect(establishSession).toHaveBeenCalledWith(
			expect.anything(),
			{ access: 'acc', refresh: 'ref' },
			false,
			expect.anything()
		);
	});

	it('sanitizes a non-relative return_url through safeReturnUrl', async () => {
		mockedExchange.mockResolvedValue({
			data: { username: 'u', access: 'acc', refresh: 'ref', return_url: 'https://evil.example' },
			error: undefined,
			response: { ok: true, status: 200 }
		} as never);

		expect((await loadRedirect('?token=good')).location).toBe('/dashboard');
	});

	it('drops the ?et= of the event token that the login just claimed (#1274)', async () => {
		mockedExchange.mockResolvedValue({
			data: {
				username: 'u',
				access: 'acc',
				refresh: 'ref',
				return_url: '/events/acme/gala?et=et-1'
			},
			error: undefined,
			response: { ok: true, status: 200 }
		} as never);
		vi.mocked(establishSession).mockResolvedValueOnce({
			event: { type: 'event', success: true, token: 'et-1' }
		});

		expect((await loadRedirect('?token=good')).location).toBe('/events/acme/gala');
	});

	it('keeps the ?et= when the event claim did not succeed', async () => {
		mockedExchange.mockResolvedValue({
			data: {
				username: 'u',
				access: 'acc',
				refresh: 'ref',
				return_url: '/events/acme/gala?et=et-1'
			},
			error: undefined,
			response: { ok: true, status: 200 }
		} as never);
		vi.mocked(establishSession).mockResolvedValueOnce({
			event: { type: 'event', success: false }
		});

		expect((await loadRedirect('?token=good')).location).toBe('/events/acme/gala?et=et-1');
	});

	it('keeps an ?et= for another token than the one it claimed', async () => {
		mockedExchange.mockResolvedValue({
			data: {
				username: 'u',
				access: 'acc',
				refresh: 'ref',
				return_url: '/events/acme/gala?et=other'
			},
			error: undefined,
			response: { ok: true, status: 200 }
		} as never);
		vi.mocked(establishSession).mockResolvedValueOnce({
			event: { type: 'event', success: true, token: 'et-1' }
		});

		expect((await loadRedirect('?token=good')).location).toBe('/events/acme/gala?et=other');
	});

	it('redirects to the login error page when the exchange throws', async () => {
		mockedExchange.mockRejectedValue(new Error('network'));
		expect(await loadRedirect('?token=x')).toEqual({
			status: 303,
			location: '/login?error=oidc_state'
		});
	});
});

describe('/auth/callback 2FA challenge', () => {
	const mockedOtp = vi.mocked(authObtainTokenWithOtp);

	function loadWithHeaders(search: string) {
		const setHeaders = vi.fn();
		const args = { ...loadArgs(search), setHeaders } as unknown as Parameters<typeof load>[0];
		return { setHeaders, run: () => load(args) };
	}

	function actionArgs(fields: Record<string, string>, tenant?: unknown) {
		const body = new FormData();
		for (const [k, v] of Object.entries(fields)) body.set(k, v);
		return {
			request: { formData: async () => body },
			locals: { tenant },
			cookies: { set: vi.fn(), get: vi.fn(), delete: vi.fn() },
			fetch: vi.fn(),
			setHeaders: vi.fn()
		} as unknown as Parameters<typeof actions.otp>[0];
	}

	async function runOtp(fields: Record<string, string>) {
		try {
			return { result: await actions.otp(actionArgs(fields)) };
		} catch (err) {
			const r = err as { status?: number; location?: string };
			if (typeof r.location === 'string') return { redirect: r };
			throw err;
		}
	}

	function otpReply(status: number, data?: unknown, error?: unknown) {
		mockedOtp.mockResolvedValue({
			data,
			error,
			response: new Response(null, { status })
		} as never);
	}

	beforeEach(() => {
		mockedOtp.mockReset();
		vi.mocked(log.warning).mockClear();
		vi.mocked(log.error).mockClear();
	});

	it('returns the challenge, no-store headers, and sets no session', async () => {
		mockedExchange.mockResolvedValue({
			data: { type: 'otp', token: 'tmp-1', return_url: '/events' },
			error: undefined,
			response: { ok: true, status: 200 }
		} as never);
		const { setHeaders, run } = loadWithHeaders('?token=good');
		expect(await run()).toEqual({ otp: { tempToken: 'tmp-1', returnUrl: '/events' } });
		expect(setHeaders).toHaveBeenCalledWith({
			'Cache-Control': 'no-store',
			'Referrer-Policy': 'no-referrer'
		});
		expect(establishSession).not.toHaveBeenCalled();
	});

	it('sanitizes the return_url of a challenge', async () => {
		mockedExchange.mockResolvedValue({
			data: { token: 'tmp-1', return_url: 'https://evil.example' },
			error: undefined,
			response: { ok: true, status: 200 }
		} as never);
		const { run } = loadWithHeaders('?token=good');
		expect(await run()).toMatchObject({ otp: { returnUrl: '/dashboard' } });
	});

	it('establishes the session and redirects after a right code', async () => {
		otpReply(200, { access: 'a2', refresh: 'r2' });
		const out = await runOtp({ tempToken: 'tmp-1', code: '123456', returnUrl: '/events' });
		expect(out.redirect).toMatchObject({ status: 303, location: '/events' });
		expect(establishSession).toHaveBeenCalledWith(
			expect.anything(),
			{ access: 'a2', refresh: 'r2' },
			true,
			expect.anything()
		);
	});

	it('falls back to the dashboard for an unsafe hidden returnUrl', async () => {
		otpReply(200, { access: 'a2', refresh: 'r2' });
		const out = await runOtp({ tempToken: 'tmp-1', code: '123456', returnUrl: '//evil.example' });
		expect(out.redirect?.location).toBe('/dashboard');
	});

	it('sends a wrong code (401) back to login', async () => {
		otpReply(401, undefined, { detail: 'no' });
		const out = await runOtp({ tempToken: 'tmp-1', code: '123456', returnUrl: '/events' });
		expect(out.redirect).toMatchObject({ status: 303, location: '/login?error=oidc_otp' });
		expect(establishSession).not.toHaveBeenCalled();
	});

	it('sends a locked account back to login', async () => {
		otpReply(429, undefined, { code: 'totp_locked' });
		const out = await runOtp({ tempToken: 'tmp-1', code: '123456', returnUrl: '/events' });
		expect(out.redirect?.location).toBe('/login?error=oidc_otp_locked');
	});

	it('stays on the step with the token on a plain rate limit', async () => {
		otpReply(429, undefined, { detail: 'slow' });
		const out = await runOtp({ tempToken: 'tmp-1', code: '123456', returnUrl: '/events' });
		expect(out.result).toMatchObject({
			status: 429,
			data: { tempToken: 'tmp-1', returnUrl: '/events' }
		});
	});

	it('stays on the step, without an API call, for a malformed code', async () => {
		const out = await runOtp({ tempToken: 'tmp-1', code: '12', returnUrl: '/events' });
		expect(out.result).toMatchObject({ status: 400, data: { tempToken: 'tmp-1' } });
		expect(mockedOtp).not.toHaveBeenCalled();
	});

	it('restarts sign-in on an unexpected error and never logs the temp token or code', async () => {
		mockedOtp.mockRejectedValue(new TypeError('fetch failed'));
		const out = await runOtp({ tempToken: 'SECRET-TMP', code: '987654', returnUrl: '/events' });
		expect(out.redirect?.location).toBe('/login?error=oidc_state');
		const logged = JSON.stringify([
			...vi.mocked(log.error).mock.calls,
			...vi.mocked(log.warning).mock.calls
		]);
		expect(logged).not.toContain('SECRET-TMP');
		expect(logged).not.toContain('987654');
	});
});

describe('/auth/callback on a custom domain (tenant)', () => {
	const tenant = { slug: 'acme' };

	beforeEach(() => {
		mockedExchange.mockReset();
		vi.mocked(authObtainTokenWithOtp).mockReset();
	});

	it('renders the code step for a 2FA account, with no session set', async () => {
		mockedExchange.mockResolvedValue({
			data: { type: 'otp', token: 'tmp-t', return_url: '/events' },
			error: undefined,
			response: { ok: true, status: 200 }
		} as never);

		const args = { ...loadArgs('?token=good', tenant), setHeaders: vi.fn() };
		const result = await load(args as unknown as Parameters<typeof load>[0]);

		expect(result).toEqual({ otp: { tempToken: 'tmp-t', returnUrl: '/events' } });
		expect(establishSession).not.toHaveBeenCalled();
	});

	it('establishes a non-persistent session after a right code', async () => {
		vi.mocked(authObtainTokenWithOtp).mockResolvedValue({
			data: { access: 'a2', refresh: 'r2' },
			error: undefined,
			response: new Response(null, { status: 200 })
		} as never);
		const body = new FormData();
		body.set('tempToken', 'tmp-t');
		body.set('code', '123456');
		body.set('returnUrl', '/events');

		try {
			await actions.otp({
				request: { formData: async () => body },
				locals: { tenant },
				cookies: { set: vi.fn(), get: vi.fn(), delete: vi.fn() },
				fetch: vi.fn(),
				setHeaders: vi.fn()
			} as unknown as Parameters<typeof actions.otp>[0]);
		} catch (err) {
			expect((err as { location?: string }).location).toBe('/events');
		}

		expect(establishSession).toHaveBeenCalledWith(
			expect.anything(),
			{ access: 'a2', refresh: 'r2' },
			false,
			expect.anything()
		);
	});
});
