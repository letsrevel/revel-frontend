import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('$app/environment', () => ({ dev: false }));
vi.mock('$lib/api/client', () => ({
	authOidcExchange: vi.fn(),
	authObtainTokenWithOtp: vi.fn()
}));
vi.mock('$lib/server/session', async (importOriginal) => ({
	...(await importOriginal<typeof import('$lib/server/session')>()),
	establishSession: vi.fn()
}));
vi.mock('$lib/server/logger', () => ({
	log: { debug: vi.fn(), warning: vi.fn(), error: vi.fn() }
}));

import { authOidcExchange, authObtainTokenWithOtp } from '$lib/api/client';
import { log } from '$lib/server/logger';
import { establishSession } from '$lib/server/session';
import { strictSetHeaders } from '$lib/test-utils/strict-set-headers';
import { load, actions } from './+page.server';

const mockedExchange = vi.mocked(authOidcExchange);

function makeCookies(jar: Record<string, string> = {}) {
	return { set: vi.fn(), get: vi.fn((k: string) => jar[k]), delete: vi.fn() };
}

/** Default: the browser holds the flow cookie, so the hand-off may be redeemed. */
function loadArgs(
	search: string,
	tenant?: unknown,
	jar: Record<string, string> = { oidc_flow: 'n' },
	user?: unknown,
	method = 'GET'
) {
	return {
		locals: { tenant, user },
		url: new URL(`http://localhost:5173/auth/callback${search}`),
		request: new Request(`http://localhost:5173/auth/callback${search}`, { method }),
		cookies: makeCookies(jar),
		fetch: vi.fn(),
		setHeaders: vi.fn()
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
	vi.mocked(establishSession).mockReset();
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
			expect.objectContaining({ body: { token: 'good', binding: null } })
		);
		expect(establishSession).toHaveBeenCalledWith(
			expect.anything(),
			{ access: 'acc', refresh: 'ref' },
			'persistent'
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
			'session'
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

	it('sends the user to the pending organization invitation page after sign-in', async () => {
		mockedExchange.mockResolvedValue({
			data: { username: 'u', access: 'acc', refresh: 'ref', return_url: '/events' },
			error: undefined,
			response: { ok: true, status: 200 }
		} as never);
		const args = loadArgs('?token=good', undefined, { oidc_flow: 'n', pending_org_token: 'ot-1' });
		let location = '';
		try {
			await load(args);
		} catch (err) {
			location = (err as { location: string }).location;
		}
		expect(location).toBe(`/join/org/ot-1?returnUrl=${encodeURIComponent('/events')}`);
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
			'Referrer-Policy': 'strict-origin'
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
			'persistent'
		);
	});

	it('redirects the otp action to the pending invitation page', async () => {
		otpReply(200, { access: 'a2', refresh: 'r2' });
		const args = actionArgs({ tempToken: 'tmp-1', code: '123456', returnUrl: '/events' });
		(args.cookies.get as ReturnType<typeof vi.fn>).mockImplementation((k: string) =>
			k === 'pending_org_token' ? 'ot-9' : undefined
		);
		await expect(actions.otp(args)).rejects.toMatchObject({
			location: `/join/org/ot-9?returnUrl=${encodeURIComponent('/events')}`
		});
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
		// The page keeps the code step from `form.otp`, also on the confirm path (no load-driven otp).
		expect(out.result).toMatchObject({
			data: { otp: { tempToken: 'tmp-1', returnUrl: '/events' } }
		});
	});

	it('stays on the step, without an API call, for a malformed code', async () => {
		const out = await runOtp({ tempToken: 'tmp-1', code: '12', returnUrl: '/events' });
		expect(out.result).toMatchObject({
			status: 400,
			data: { tempToken: 'tmp-1', otp: { tempToken: 'tmp-1', returnUrl: '/events' } }
		});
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

		await expect(
			actions.otp({
				request: { formData: async () => body },
				locals: { tenant },
				cookies: { set: vi.fn(), get: vi.fn(), delete: vi.fn() },
				fetch: vi.fn(),
				setHeaders: vi.fn()
			} as unknown as Parameters<typeof actions.otp>[0])
		).rejects.toMatchObject({ location: '/events' });

		expect(establishSession).toHaveBeenCalledWith(
			expect.anything(),
			{ access: 'a2', refresh: 'r2' },
			'session'
		);
	});
});

describe('/auth/callback browser binding', () => {
	const goodReply = {
		data: { username: 'u', access: 'acc', refresh: 'ref', return_url: '/events' },
		error: undefined,
		response: { ok: true, status: 200 }
	};

	it('does not call the exchange without the flow cookie, and asks to confirm', async () => {
		const args = loadArgs('?token=crafted', undefined, {}, { id: 'u1', email: 'a@b.example' });
		const result = await load(args);
		expect(mockedExchange).not.toHaveBeenCalled();
		expect(establishSession).not.toHaveBeenCalled();
		expect(result).toEqual({
			confirm: { token: 'crafted', currentEmail: 'a@b.example', expectedUser: 'u1' }
		});
		expect(args.setHeaders).toHaveBeenCalledWith({
			'Cache-Control': 'no-store',
			'Referrer-Policy': 'strict-origin'
		});
	});

	it('reports a signed-in user without email as an empty string, and a guest as null', async () => {
		expect(await load(loadArgs('?token=t', undefined, {}, { id: 'u1' }))).toEqual({
			confirm: { token: 't', currentEmail: '', expectedUser: 'u1' }
		});
		expect(await load(loadArgs('?token=t', undefined, {}, null))).toEqual({
			confirm: { token: 't', currentEmail: null, expectedUser: '' }
		});
	});

	it('asks before switching accounts: a signed-in visitor gets the confirm step even with the flow cookie', async () => {
		const args = loadArgs(
			'?token=t',
			undefined,
			{ oidc_flow: 'n' },
			{ id: 'u1', email: 'a@b.example' }
		);
		const result = await load(args);
		expect(mockedExchange).not.toHaveBeenCalled();
		expect(result).toEqual({
			confirm: { token: 't', currentEmail: 'a@b.example', expectedUser: 'u1' }
		});
	});

	it('deletes the flow cookie when it redeems (single use)', async () => {
		mockedExchange.mockResolvedValue(goodReply as never);
		const args = loadArgs('?token=good');
		await expect(load(args)).rejects.toMatchObject({ location: '/events' });
		expect(args.cookies.delete).toHaveBeenCalledWith(
			'oidc_flow',
			expect.objectContaining({ path: '/auth' })
		);
	});

	it('the exchange action redeems the hidden token and deletes the flow cookie', async () => {
		mockedExchange.mockResolvedValue(goodReply as never);
		const body = new FormData();
		body.set('token', 'tok');
		const cookies = makeCookies({ oidc_flow: 'n' });
		await expect(
			actions.exchange({
				request: { formData: async () => body },
				locals: {},
				cookies,
				fetch: vi.fn(),
				setHeaders: vi.fn()
			} as unknown as Parameters<typeof actions.exchange>[0])
		).rejects.toMatchObject({ status: 303, location: '/events' });
		expect(mockedExchange).toHaveBeenCalledWith(
			expect.objectContaining({ body: { token: 'tok', binding: null } })
		);
		expect(cookies.delete).toHaveBeenCalledWith(
			'oidc_flow',
			expect.objectContaining({ path: '/auth' })
		);
		expect(establishSession).toHaveBeenCalledWith(
			expect.anything(),
			{ access: 'acc', refresh: 'ref' },
			'persistent'
		);
	});

	it('the exchange action with no token goes to the login error page', async () => {
		const body = new FormData();
		await expect(
			actions.exchange({
				request: { formData: async () => body },
				locals: {},
				cookies: makeCookies(),
				fetch: vi.fn(),
				setHeaders: vi.fn()
			} as unknown as Parameters<typeof actions.exchange>[0])
		).rejects.toMatchObject({ location: '/login?error=oidc_state' });
		expect(mockedExchange).not.toHaveBeenCalled();
	});

	function exchangeEvent(fields: Record<string, string>, locals: unknown) {
		const body = new FormData();
		for (const [k, v] of Object.entries(fields)) body.set(k, v);
		return {
			request: { formData: async () => body },
			locals,
			cookies: makeCookies({ oidc_flow: 'n' }),
			fetch: vi.fn(),
			setHeaders: vi.fn()
		} as unknown as Parameters<typeof actions.exchange>[0];
	}

	it('the exchange action does not redeem when the session changed since the confirm step', async () => {
		const result = await actions.exchange(
			exchangeEvent(
				{ token: 'tok', expectedUser: '' },
				{ user: { id: 'u2', email: 'new@b.example' } }
			)
		);
		expect(mockedExchange).not.toHaveBeenCalled();
		expect(establishSession).not.toHaveBeenCalled();
		expect(result).toEqual({
			confirm: { token: 'tok', currentEmail: 'new@b.example', expectedUser: 'u2' }
		});
	});

	it('the exchange action redeems when the session is the one that was confirmed', async () => {
		mockedExchange.mockResolvedValue(goodReply as never);
		await expect(
			actions.exchange(
				exchangeEvent({ token: 'tok', expectedUser: 'u1' }, { user: { id: 'u1', email: 'a@b' } })
			)
		).rejects.toMatchObject({ status: 303, location: '/events' });
		expect(mockedExchange).toHaveBeenCalled();
	});

	it('a POST re-render with no token in the URL does not redirect (the code step shows)', async () => {
		const args = loadArgs('', undefined, {}, undefined, 'POST');
		await expect(load(args)).resolves.toEqual({});
	});

	it('a GET with no token still redirects to the login error page', async () => {
		await expect(load(loadArgs(''))).rejects.toMatchObject({
			location: '/login?error=oidc_state'
		});
	});
});

describe('/auth/callback browser binding cookie', () => {
	const SECRET = 'S3cretBindingValue_abcdefghijklmnopqrstuvwxyz0';
	const goodReply = {
		data: { username: 'u', access: 'acc', refresh: 'ref', return_url: '/events' },
		error: undefined,
		response: { ok: true, status: 200 }
	};

	beforeEach(() => {
		vi.mocked(log.warning).mockClear();
		vi.mocked(log.error).mockClear();
		vi.mocked(log.debug).mockClear();
	});

	function exchangeEvent(jar: Record<string, string>) {
		const body = new FormData();
		body.set('token', 'tok');
		return {
			request: { formData: async () => body },
			locals: {},
			cookies: makeCookies(jar),
			fetch: vi.fn(),
			setHeaders: vi.fn()
		} as unknown as Parameters<typeof actions.exchange>[0];
	}

	it('load sends the binding cookie value with the token', async () => {
		mockedExchange.mockResolvedValue(goodReply as never);
		const args = loadArgs('?token=good', undefined, {
			oidc_flow: 'n',
			'__Host-oidc_binding': SECRET
		});
		await expect(load(args)).rejects.toMatchObject({ location: '/events' });
		expect(mockedExchange).toHaveBeenCalledWith(
			expect.objectContaining({ body: { token: 'good', binding: SECRET } })
		);
	});

	it('the exchange action sends the binding cookie value too', async () => {
		mockedExchange.mockResolvedValue(goodReply as never);
		await expect(
			actions.exchange(exchangeEvent({ oidc_flow: 'n', '__Host-oidc_binding': SECRET }))
		).rejects.toMatchObject({ location: '/events' });
		expect(mockedExchange).toHaveBeenCalledWith(
			expect.objectContaining({ body: { token: 'tok', binding: SECRET } })
		);
	});

	it('sends binding: null when the cookie is missing, and still calls the exchange', async () => {
		mockedExchange.mockResolvedValue(goodReply as never);
		await expect(load(loadArgs('?token=good'))).rejects.toMatchObject({ location: '/events' });
		expect(mockedExchange).toHaveBeenCalledTimes(1);
		expect(mockedExchange).toHaveBeenCalledWith(
			expect.objectContaining({ body: { token: 'good', binding: null } })
		);
	});

	it('sends binding: null for an empty cookie value', async () => {
		mockedExchange.mockResolvedValue(goodReply as never);
		const args = loadArgs('?token=good', undefined, { oidc_flow: 'n', '__Host-oidc_binding': '' });
		await expect(load(args)).rejects.toMatchObject({ location: '/events' });
		expect(mockedExchange).toHaveBeenCalledWith(
			expect.objectContaining({ body: { token: 'good', binding: null } })
		);
	});

	it('never deletes or rewrites the binding cookie', async () => {
		mockedExchange.mockResolvedValue(goodReply as never);
		const args = loadArgs('?token=good', undefined, {
			oidc_flow: 'n',
			'__Host-oidc_binding': SECRET
		});
		await expect(load(args)).rejects.toMatchObject({ location: '/events' });
		const touched = [
			...vi.mocked(args.cookies.delete).mock.calls,
			...vi.mocked(args.cookies.set).mock.calls
		].map((c) => c[0]);
		expect(touched).not.toContain('__Host-oidc_binding');
		expect(touched).not.toContain('oidc_binding');
	});

	it('never passes the secret to the logger, also when the exchange fails', async () => {
		mockedExchange.mockResolvedValue({
			data: undefined,
			error: { detail: 'invalid' },
			response: { ok: false, status: 401 }
		} as never);
		await expect(
			load(loadArgs('?token=t', undefined, { oidc_flow: 'n', '__Host-oidc_binding': SECRET }))
		).rejects.toMatchObject({ location: '/login?error=oidc_state' });
		mockedExchange.mockRejectedValue(new Error('network'));
		await expect(
			load(loadArgs('?token=t', undefined, { oidc_flow: 'n', '__Host-oidc_binding': SECRET }))
		).rejects.toMatchObject({ location: '/login?error=oidc_state' });
		const logged = JSON.stringify([
			...vi.mocked(log.error).mock.calls,
			...vi.mocked(log.warning).mock.calls,
			...vi.mocked(log.debug).mock.calls
		]);
		expect(logged).not.toContain(SECRET);
	});
});

describe('/auth/callback native POST', () => {
	async function postThenLoad(
		name: 'exchange' | 'otp',
		fields: Record<string, string>,
		user?: { id: string }
	) {
		const { headers, setHeaders } = strictSetHeaders();
		const body = new FormData();
		for (const [k, v] of Object.entries(fields)) body.set(k, v);
		await actions[name]({
			request: { formData: async () => body },
			locals: { user },
			cookies: makeCookies(),
			fetch: vi.fn(),
			setHeaders
		} as never);
		await load({ ...loadArgs(`?/${name}`, undefined, {}, user, 'POST'), setHeaders });
		expect(headers).toEqual({ 'cache-control': 'no-store', 'referrer-policy': 'strict-origin' });
	}

	it('does not throw after a session mismatch', async () => {
		await postThenLoad('exchange', { token: 't', expectedUser: '' }, { id: 'u2' });
	});

	it('does not throw after a 2FA challenge', async () => {
		mockedExchange.mockResolvedValue({
			data: { type: 'otp', token: 'tmp-1', return_url: '/events' },
			error: undefined,
			response: { ok: true, status: 200 }
		} as never);
		await postThenLoad('exchange', { token: 't', expectedUser: '' });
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
