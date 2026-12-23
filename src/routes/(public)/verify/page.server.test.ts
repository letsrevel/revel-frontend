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
vi.mock('$lib/server/logger', () => ({
	log: { debug: vi.fn(), warning: vi.fn(), error: vi.fn() }
}));
vi.mock('$lib/seo', () => ({ buildSeo: () => ({}) }));
vi.mock('$lib/seo/server', () => ({ resolveLang: () => 'en' }));

import { accountVerifyEmail } from '$lib/api/generated/sdk.gen';
import { authObtainTokenWithOtp } from '$lib/api/client';
import { strictSetHeaders } from '$lib/test-utils/strict-set-headers';
import { load, actions } from './+page.server';

const mockedVerify = vi.mocked(accountVerifyEmail);

function loadArgs(search: string, user?: { id: string; email?: string }) {
	return {
		url: new URL(`http://localhost:5173/verify${search}`),
		request: new Request(`http://localhost:5173/verify${search}`),
		cookies: { set: vi.fn(), get: vi.fn(), delete: vi.fn() },
		fetch: vi.fn(),
		setHeaders: vi.fn(),
		locals: { tenant: null, user }
	} as unknown as Parameters<typeof load>[0];
}

function jwt(payload: object): string {
	const enc = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
	return `${enc({ alg: 'HS256' })}.${enc(payload)}.sig`;
}

function verifyEvent(
	fields: Record<string, string>,
	cookieValues: Record<string, string> = {},
	user?: { id: string; email?: string }
) {
	const body = new FormData();
	for (const [k, v] of Object.entries(fields)) body.set(k, v);
	const cookies = {
		set: vi.fn(),
		get: vi.fn((k: string) => cookieValues[k]),
		delete: vi.fn()
	};
	const fetchFn = vi.fn();
	return {
		cookies,
		fetchFn,
		event: {
			request: { formData: async () => body },
			cookies,
			fetch: fetchFn,
			locals: { tenant: null, user },
			setHeaders: vi.fn()
		} as unknown as Parameters<typeof actions.verify>[0]
	};
}

async function runVerify(
	fields: Record<string, string>,
	cookieValues: Record<string, string> = {},
	user?: { id: string; email?: string }
) {
	const { cookies, fetchFn, event } = verifyEvent(fields, cookieValues, user);
	try {
		return { cookies, fetchFn, result: await actions.verify(event) };
	} catch (err) {
		const r = err as { status?: number; location?: string };
		if (r.status === 303 && typeof r.location === 'string') {
			return { cookies, fetchFn, redirect: r.location };
		}
		throw err;
	}
}

async function redirectFor(returnUrl?: string): Promise<string> {
	const out = await runVerify({ token: 't', ...(returnUrl === undefined ? {} : { returnUrl }) });
	if (!out.redirect) throw new Error('verify did not redirect');
	return out.redirect;
}

beforeEach(() => {
	mockedVerify.mockReset();
	mockedVerify.mockResolvedValue({
		data: { user: { id: 'u' }, token: { access: 'acc', refresh: 'ref' } },
		error: undefined,
		response: { ok: true, status: 200 }
	} as never);
});

describe('/verify GET is inert', () => {
	it('shows the missing-token error without a token', async () => {
		expect(await load(loadArgs(''))).toMatchObject({
			success: false,
			error: m['serverErrors.public.verificationTokenMissing']()
		});
	});

	it('calls no API and sets no cookie, and returns the confirm data', async () => {
		const token = jwt({ email: 'ann@example.com' });
		const args = loadArgs(`?token=${token}&returnUrl=%2Fx&return_host=h.example`);
		const result = await load(args);
		expect(mockedVerify).not.toHaveBeenCalled();
		expect(args.cookies.set).not.toHaveBeenCalled();
		expect(result).toMatchObject({
			confirm: {
				token,
				returnUrl: '/x',
				returnHost: 'h.example',
				email: 'ann@example.com',
				currentEmail: null,
				expectedUser: ''
			}
		});
		expect(args.setHeaders).toHaveBeenCalledWith(
			expect.objectContaining({ 'Cache-Control': 'no-store' })
		);
	});

	it('reports the signed-in address, or an empty string when it is unknown', async () => {
		expect(await load(loadArgs('?token=t', { id: 'u1', email: 'me@example.com' }))).toMatchObject({
			confirm: { currentEmail: 'me@example.com', expectedUser: 'u1' }
		});
		expect(await load(loadArgs('?token=t', { id: 'u1' }))).toMatchObject({
			confirm: { currentEmail: '' }
		});
	});

	it('shows no address for a token that does not decode or has no string email', async () => {
		expect(await load(loadArgs('?token=garbage'))).toMatchObject({ confirm: { email: null } });
		expect(await load(loadArgs(`?token=${jwt({ email: 5 })}`))).toMatchObject({
			confirm: { email: null }
		});
	});
});

describe('/verify redirect target', () => {
	it('lands on the profile page when there is no returnUrl', async () => {
		const out = await runVerify({ token: 't' });
		expect(out.redirect).toBe('/account/profile');
		expect(out.cookies.set).toHaveBeenCalledWith('access_token', 'acc', expect.anything());
		expect(out.cookies.set).toHaveBeenCalledWith('refresh_token', 'ref', expect.anything());
	});

	it('follows a safe relative returnUrl', async () => {
		const target = '/oauth/authorize?client_id=x&resource=a&resource=b';
		expect(await redirectFor(target)).toBe(target);
	});

	it('keeps the ?et= and makes no claim request (an invitation is never claimed here)', async () => {
		const target = '/events/acme/gala?et=et-1';
		const out = await runVerify({ token: 't', returnUrl: target });
		expect(out.redirect).toBe(target);
		expect(out.fetchFn).not.toHaveBeenCalled();
	});

	it('sends a pending organization invitation to its join page, with no claim request', async () => {
		const out = await runVerify(
			{ token: 't', returnUrl: '/events/acme/gala' },
			{ pending_org_token: 'org-tok' }
		);
		expect(out.redirect).toBe(
			`/join/org/org-tok?returnUrl=${encodeURIComponent('/events/acme/gala')}`
		);
		expect(out.fetchFn).not.toHaveBeenCalled();
	});

	it('treats the once-decoded /%2F%2Fevil as a harmless path, not //evil', async () => {
		expect(await redirectFor('/%2F%2Fevil')).toBe('/%2F%2Fevil');
	});

	it.each(['https://evil.com', '//evil.com', '/\\evil.com', 'javascript:alert(1)', '/\t//evil'])(
		'falls back to the profile page for %s',
		async (value) => {
			expect(await redirectFor(value)).toBe('/account/profile');
		}
	);

	it('does not redirect when verification fails', async () => {
		mockedVerify.mockResolvedValue({
			data: undefined,
			error: { detail: 'expired' },
			response: { ok: false, status: 400 }
		} as never);
		const out = await runVerify({ token: 't', returnUrl: '/x' });
		expect(out.redirect).toBeUndefined();
		expect(out.result).toMatchObject({ success: false });
		expect(out.cookies.set).not.toHaveBeenCalled();
	});

	it('does not spend the token when the session changed since the confirm step', async () => {
		const token = jwt({ email: 'ann@example.com' });
		const out = await runVerify(
			{ token, returnUrl: '/x', returnHost: 'h.example', expectedUser: '' },
			{},
			{ id: 'u2', email: 'new@example.com' }
		);
		expect(mockedVerify).not.toHaveBeenCalled();
		expect(out.cookies.set).not.toHaveBeenCalled();
		expect(out.redirect).toBeUndefined();
		expect(out.result).toEqual({
			confirm: {
				token,
				returnUrl: '/x',
				returnHost: 'h.example',
				email: 'ann@example.com',
				currentEmail: 'new@example.com',
				expectedUser: 'u2'
			}
		});
	});

	it('spends the token when the session is the one that was confirmed', async () => {
		const out = await runVerify(
			{ token: 't', expectedUser: 'u1' },
			{},
			{ id: 'u1', email: 'a@example.com' }
		);
		expect(mockedVerify).toHaveBeenCalled();
		expect(out.redirect).toBe('/account/profile');
	});

	it('refuses a post without a token', async () => {
		const out = await runVerify({});
		expect(out.result).toMatchObject({
			success: false,
			error: m['serverErrors.public.verificationTokenMissing']()
		});
		expect(mockedVerify).not.toHaveBeenCalled();
	});
});

describe('/verify typed link-token errors (BE #1373)', () => {
	function rejectWith(error: unknown, status = 400): void {
		mockedVerify.mockResolvedValue({
			data: undefined,
			error,
			response: new Response(null, { status })
		} as never);
	}
	const run = async () => (await runVerify({ token: 't' })).result;

	it('shows the expired copy for code token_expired', async () => {
		rejectWith({ detail: 'Token has expired.', code: 'token_expired' });
		expect(await run()).toMatchObject({
			success: false,
			error: m['serverErrors.public.verificationTokenExpired']()
		});
	});

	it('shows the invalid copy for code invalid_token', async () => {
		rejectWith({ detail: 'Invalid token.', code: 'invalid_token' });
		expect(await run()).toMatchObject({
			success: false,
			error: m['serverErrors.public.verificationTokenInvalid']()
		});
	});

	it('shows the backend detail for a code-less 400', async () => {
		rejectWith({ detail: 'Token has been used.' });
		expect(await run()).toMatchObject({ success: false, error: 'Token has been used.' });
	});

	it.each(['Invalid token: Not enough segments', 'Ungültiger Token: boom'])(
		'treats the legacy code-less "%s" as invalid, never showing the raw text',
		async (detail) => {
			rejectWith({ detail });
			const result = await run();
			expect(result).toMatchObject({
				error: m['serverErrors.public.verificationTokenInvalid']()
			});
			expect(JSON.stringify(result)).not.toMatch(/segments|boom/);
		}
	);

	it('maps a 429 to the rate-limit copy, never the raw detail', async () => {
		rejectWith({ detail: 'Request was throttled.' }, 429);
		expect(await run()).toMatchObject({ error: m['serverErrors.public.tooManyAttempts']() });
	});

	it.each([401, 403, 500])(
		'maps a %i to the generic failure copy, no raw detail',
		async (status) => {
			rejectWith({ detail: 'Internal secret detail' }, status);
			const result = await run();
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
		expect(await run()).toMatchObject({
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
		const { cookies, event } = verifyEvent({
			token: 't',
			returnUrl: '/x',
			returnHost: 'h.example'
		});
		const result = await actions.verify(event);
		expect(result).toMatchObject({
			success: true,
			otp: { tempToken: 'tmp-1' },
			returnUrl: '/x',
			returnHost: 'h.example'
		});
		expect(cookies.set).not.toHaveBeenCalled();
		expect(event.setHeaders).toHaveBeenCalledWith({
			'Cache-Control': 'no-store',
			'Referrer-Policy': 'strict-origin'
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

describe('/verify native POST', () => {
	async function postThenLoad(
		name: 'verify' | 'otp',
		fields: Record<string, string>,
		user?: { id: string }
	) {
		const { headers, setHeaders } = strictSetHeaders();
		const { event } = verifyEvent(fields, {}, user);
		await actions[name]({ ...event, setHeaders } as never);
		await load({ ...loadArgs(`?/${name}`, user), setHeaders });
		expect(headers).toEqual({ 'cache-control': 'no-store', 'referrer-policy': 'strict-origin' });
	}

	it('does not throw after a session mismatch', async () => {
		await postThenLoad('verify', { token: 't', expectedUser: '' }, { id: 'u2' });
	});

	it('does not throw after a 2FA challenge', async () => {
		mockedVerify.mockResolvedValue({
			data: { user: { id: 'u' }, token: { token: 'tmp-1', type: 'otp' } },
			error: undefined,
			response: { ok: true, status: 200 }
		} as never);
		await postThenLoad('verify', { token: 't' });
	});

	it('does not throw after a throttled code', async () => {
		vi.mocked(authObtainTokenWithOtp).mockResolvedValue({
			data: undefined,
			error: { detail: 'slow' },
			response: new Response(null, { status: 429 })
		} as never);
		await postThenLoad('otp', { tempToken: 'tmp-1', code: '123456' });
	});
});
