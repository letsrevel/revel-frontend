import { describe, it, expect, vi, beforeEach } from 'vitest';
import * as m from '$lib/paraglide/messages.js';

vi.mock('$lib/api/generated/sdk.gen', () => ({
	accountVerifyEmail: vi.fn()
}));
vi.mock('$lib/api/client', () => ({ authObtainTokenWithOtp: vi.fn() }));
vi.mock('$lib/utils/cookies', async (importOriginal) => ({
	...(await importOriginal<typeof import('$lib/utils/cookies')>()),
	getAccessTokenCookieOptions: () => ({ path: '/' }),
	getRefreshTokenCookieOptions: () => ({ path: '/' })
}));
vi.mock('$lib/server/token-claim', async (importOriginal) => ({
	...(await importOriginal<typeof import('$lib/server/token-claim')>()),
	claimPendingTokens: vi.fn().mockResolvedValue({}),
	setClaimFlashCookie: vi.fn()
}));
vi.mock('$lib/server/logger', () => ({
	log: { debug: vi.fn(), warning: vi.fn(), error: vi.fn() }
}));
vi.mock('$lib/seo', () => ({ buildSeo: () => ({}) }));
vi.mock('$lib/seo/server', () => ({ resolveLang: () => 'en' }));

import { accountVerifyEmail } from '$lib/api/generated/sdk.gen';
import { claimPendingTokens } from '$lib/server/token-claim';
import { authObtainTokenWithOtp } from '$lib/api/client';
import { load, actions } from './+page.server';

const mockedVerify = vi.mocked(accountVerifyEmail);

function loadArgs(search: string) {
	return {
		url: new URL(`http://localhost:5173/verify${search}`),
		request: new Request(`http://localhost:5173/verify${search}`),
		cookies: { set: vi.fn(), get: vi.fn(), delete: vi.fn() },
		fetch: vi.fn(),
		locals: { tenant: null }
	} as unknown as Parameters<typeof load>[0];
}

async function loadRedirect(search: string): Promise<string> {
	try {
		await load(loadArgs(search));
	} catch (err) {
		const redirect = err as { status?: number; location?: string };
		if (redirect.status === 303 && typeof redirect.location === 'string') return redirect.location;
		throw err;
	}
	throw new Error('load() did not redirect');
}

beforeEach(() => {
	mockedVerify.mockReset();
	mockedVerify.mockResolvedValue({
		data: { user: { id: 'u' }, token: { access: 'acc', refresh: 'ref' } },
		error: undefined,
		response: { ok: true, status: 200 }
	} as never);
});

describe('/verify redirect target', () => {
	it('lands on the profile page when there is no returnUrl', async () => {
		expect(await loadRedirect('?token=t')).toBe('/account/profile');
	});

	it('follows a safe relative returnUrl', async () => {
		const target = '/oauth/authorize?client_id=x&resource=a&resource=b';
		expect(await loadRedirect(`?token=t&returnUrl=${encodeURIComponent(target)}`)).toBe(target);
	});

	it('drops the ?et= of the event token that the verification just claimed (#1274)', async () => {
		vi.mocked(claimPendingTokens).mockResolvedValueOnce({
			event: { type: 'event', success: true, token: 'et-1' }
		});
		const target = '/events/acme/gala?et=et-1';
		expect(await loadRedirect(`?token=t&returnUrl=${encodeURIComponent(target)}`)).toBe(
			'/events/acme/gala'
		);
	});

	it('keeps the ?et= when no event token was claimed', async () => {
		const target = '/events/acme/gala?et=et-1';
		expect(await loadRedirect(`?token=t&returnUrl=${encodeURIComponent(target)}`)).toBe(target);
	});

	it('treats the once-decoded /%2F%2Fevil as a harmless path, not //evil', async () => {
		expect(await loadRedirect('?token=t&returnUrl=%2F%252F%252Fevil')).toBe('/%2F%2Fevil');
	});

	it.each(['https://evil.com', '//evil.com', '/\\evil.com', 'javascript:alert(1)'])(
		'falls back to the profile page for %s',
		async (value) => {
			expect(await loadRedirect(`?token=t&returnUrl=${encodeURIComponent(value)}`)).toBe(
				'/account/profile'
			);
		}
	);

	it('falls back for a tab-smuggled protocol-relative returnUrl (/\\t//evil)', async () => {
		expect(await loadRedirect('?token=t&returnUrl=%2F%09%2F%2Fevil')).toBe('/account/profile');
	});

	it('does not redirect when verification fails', async () => {
		mockedVerify.mockResolvedValue({
			data: undefined,
			error: { detail: 'expired' },
			response: { ok: false, status: 400 }
		} as never);
		const result = await load(loadArgs('?token=t&returnUrl=%2Fx'));
		expect(result).toMatchObject({ success: false });
	});
});

describe('/verify typed link-token errors (BE #1373)', () => {
	function rejectWith(error: unknown): void {
		mockedVerify.mockResolvedValue({
			data: undefined,
			error,
			response: new Response(null, { status: 400 })
		} as never);
	}

	it('shows the expired copy for code token_expired', async () => {
		rejectWith({ detail: 'Token has expired.', code: 'token_expired' });
		expect(await load(loadArgs('?token=t'))).toMatchObject({
			success: false,
			error: m['serverErrors.public.verificationTokenExpired']()
		});
	});

	it('shows the invalid copy for code invalid_token', async () => {
		rejectWith({ detail: 'Invalid token.', code: 'invalid_token' });
		expect(await load(loadArgs('?token=t'))).toMatchObject({
			success: false,
			error: m['serverErrors.public.verificationTokenInvalid']()
		});
	});

	it('shows the backend detail for a code-less 400', async () => {
		rejectWith({ detail: 'Token has been used.' });
		expect(await load(loadArgs('?token=t'))).toMatchObject({
			success: false,
			error: 'Token has been used.'
		});
	});

	it.each(['Invalid token: Not enough segments', 'Ungültiger Token: boom'])(
		'treats the legacy code-less "%s" as invalid, never showing the raw text',
		async (detail) => {
			rejectWith({ detail });
			const result = await load(loadArgs('?token=t'));
			expect(result).toMatchObject({
				error: m['serverErrors.public.verificationTokenInvalid']()
			});
			expect(JSON.stringify(result)).not.toMatch(/segments|boom/);
		}
	);

	it('maps a 429 to the rate-limit copy, never the raw detail', async () => {
		mockedVerify.mockResolvedValue({
			data: undefined,
			error: { detail: 'Request was throttled.' },
			response: new Response(null, { status: 429 })
		} as never);
		expect(await load(loadArgs('?token=t'))).toMatchObject({
			error: m['serverErrors.public.tooManyAttempts']()
		});
	});

	it.each([401, 403, 500])(
		'maps a %i to the generic failure copy, no raw detail',
		async (status) => {
			mockedVerify.mockResolvedValue({
				data: undefined,
				error: { detail: 'Internal secret detail' },
				response: new Response(null, { status })
			} as never);
			const result = await load(loadArgs('?token=t'));
			expect(result).toMatchObject({ error: m['serverErrors.public.verificationFailed']() });
			expect(JSON.stringify(result)).not.toContain('secret');
		}
	);

	it('shows a localized message, not the transport error, when the network fails', async () => {
		mockedVerify.mockResolvedValue({
			data: undefined,
			error: new TypeError('fetch failed'),
			response: undefined
		} as never);
		const result = await load(loadArgs('?token=t'));
		expect(result).toMatchObject({
			success: false,
			error: m['serverErrors.public.unexpectedErrorVerification']()
		});
	});
});

describe('/verify 2FA challenge', () => {
	function otpEvent(fields: Record<string, string>, tenant: unknown = null) {
		const body = new FormData();
		for (const [k, v] of Object.entries(fields)) body.set(k, v);
		const cookies = { set: vi.fn(), get: vi.fn(), delete: vi.fn() };
		return {
			cookies,
			event: {
				request: { formData: async () => body },
				cookies,
				fetch: vi.fn(),
				locals: { tenant },
				setHeaders: vi.fn()
			} as unknown as Parameters<typeof actions.otp>[0]
		};
	}

	async function runOtp(fields: Record<string, string>, tenant: unknown = null) {
		const { cookies, event } = otpEvent(fields, tenant);
		try {
			return { cookies, result: await actions.otp(event) };
		} catch (err) {
			const r = err as { status?: number; location?: string };
			if (typeof r.location === 'string') return { cookies, redirect: r.location };
			throw err;
		}
	}

	function otpReply(status: number, data?: unknown, error?: unknown) {
		vi.mocked(authObtainTokenWithOtp).mockResolvedValue({
			data,
			error,
			response: new Response(null, { status })
		} as never);
	}

	it('returns the challenge and sets no cookies', async () => {
		mockedVerify.mockResolvedValue({
			data: { user: { id: 'u' }, token: { token: 'tmp-1', type: 'otp' } },
			error: undefined,
			response: { ok: true, status: 200 }
		} as never);
		const args = {
			...loadArgs('?token=t&returnUrl=%2Fx&return_host=h.example'),
			setHeaders: vi.fn()
		};
		const result = await load(args as never);
		expect(result).toMatchObject({
			success: true,
			otp: { tempToken: 'tmp-1' },
			returnUrl: '/x',
			returnHost: 'h.example'
		});
		expect(args.cookies.set).not.toHaveBeenCalled();
		expect(args.setHeaders).toHaveBeenCalledWith({
			'Cache-Control': 'no-store',
			'Referrer-Policy': 'no-referrer'
		});
	});

	it('sets the cookies and redirects after the right code', async () => {
		otpReply(200, { access: 'a2', refresh: 'r2' });
		const out = await runOtp({ tempToken: 'tmp-1', code: '123456', returnUrl: '/events' });
		expect(out.redirect).toBe('/events');
		expect(out.cookies.set).toHaveBeenCalledWith('access_token', 'a2', expect.anything());
		expect(out.cookies.set).toHaveBeenCalledWith('refresh_token', 'r2', expect.anything());
	});

	it('marks the session as remembered, so the first rotation keeps 30 days (#1496)', async () => {
		otpReply(200, { access: 'a2', refresh: 'r2' });
		const out = await runOtp({ tempToken: 'tmp-1', code: '123456', returnUrl: '/events' });
		expect(out.cookies.set).toHaveBeenCalledWith(
			'remember_me',
			'true',
			expect.objectContaining({ maxAge: 60 * 60 * 24 * 30 })
		);
	});

	it('keeps a tenant-host session session-only (#1496)', async () => {
		otpReply(200, { access: 'a2', refresh: 'r2' });
		const tenant = { id: 'org-1', slug: 'acme', name: 'Acme' };
		const out = await runOtp({ tempToken: 'tmp-1', code: '123456', returnUrl: '/events' }, tenant);
		const call = out.cookies.set.mock.calls.find((c: unknown[]) => c[0] === 'remember_me');
		expect(call?.[1]).toBe('false');
		expect(call?.[2]).not.toHaveProperty('maxAge');
	});

	it('falls back to the profile page for an unsafe hidden returnUrl', async () => {
		otpReply(200, { access: 'a2', refresh: 'r2' });
		const out = await runOtp({ tempToken: 'tmp-1', code: '123456', returnUrl: '//evil.example' });
		expect(out.redirect).toBe('/account/profile');
	});

	it('asks to sign in after a wrong code, with no cookies', async () => {
		otpReply(401, undefined, { detail: 'no' });
		const out = await runOtp({ tempToken: 'tmp-1', code: '123456' });
		expect(out.result).toMatchObject({ success: true, otpRestart: true });
		expect(out.cookies.set).not.toHaveBeenCalled();
	});
});
