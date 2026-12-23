import { describe, it, expect, vi, beforeEach } from 'vitest';

const api = vi.hoisted(() => ({
	preview: vi.fn(),
	accept: vi.fn(),
	cancel: vi.fn(),
	me: vi.fn()
}));
vi.mock('$lib/api/generated/sdk.gen', () => ({
	ownershiptransfersPreviewOffer: api.preview,
	ownershiptransfersAcceptTransfer: api.accept,
	ownershiptransfersCancelByToken: api.cancel,
	accountMe: api.me
}));
vi.mock('$lib/server/logger', () => ({ log: { error: vi.fn(), warning: vi.fn() } }));

import { strictSetHeaders } from '$lib/test-utils/strict-set-headers';
import { load, actions } from './+page.server';

const reply = (status: number, data?: unknown, error?: unknown, headers?: HeadersInit) => ({
	data: status < 300 ? data : undefined,
	error,
	response: new Response(null, { status, headers })
});

const OFFER = {
	organization: { id: 'o1', name: 'Night Club', slug: 'night-club', logo: null },
	from_name: 'Alex',
	previous_owner_role: 'stay_staff',
	expires_at: '2026-12-20T10:00:00Z',
	connected_integrations: ['Eventbrite']
};

function loadEvent(opts: { flag?: boolean; search?: string; user?: unknown } = {}) {
	return {
		parent: async () => ({ features: { ownership_transfer: opts.flag ?? true } }),
		setHeaders: vi.fn(),
		url: new URL(`http://localhost/ownership-transfer/offer${opts.search ?? ''}`),
		fetch: vi.fn(),
		locals: { user: opts.user }
	} as unknown as Parameters<typeof load>[0];
}

function action(
	name: 'accept' | 'decline',
	fields: Record<string, string>,
	user: unknown = { id: 'u1', accessToken: 'jwt' },
	setHeaders: (headers: Record<string, string>) => void = vi.fn()
) {
	const body = new FormData();
	for (const [k, v] of Object.entries(fields)) body.set(k, v);
	return actions[name]({
		request: new Request('http://localhost/x', { method: 'POST', body }),
		fetch: vi.fn(),
		setHeaders,
		locals: { user }
	} as unknown as Parameters<(typeof actions)['accept']>[0]) as Promise<{
		status?: number;
		data?: Record<string, unknown>;
		success?: boolean;
		done?: string;
	}>;
}

beforeEach(() => {
	for (const f of Object.values(api)) f.mockReset();
});

describe('offer load', () => {
	it('is a 404 while the flag is off', async () => {
		await expect(load(loadEvent({ flag: false }))).rejects.toMatchObject({ status: 404 });
	});

	it('shows the incomplete-link state and calls no API without a token', async () => {
		const out = await load(loadEvent());
		expect(out).toMatchObject({ state: 'missing' });
		expect(api.preview).not.toHaveBeenCalled();
	});

	it('returns the preview for a valid token (signed out, no 2FA lookup)', async () => {
		api.preview.mockResolvedValue(reply(200, OFFER));
		const out = await load(loadEvent({ search: '?token=abc' }));
		expect(api.preview.mock.calls[0][0].body).toEqual({ token: 'abc' });
		expect(out).toMatchObject({ state: 'ready', signedIn: false, offer: OFFER });
		expect(api.me).not.toHaveBeenCalled();
		expect(JSON.stringify(out)).not.toContain('abc');
	});

	it('reads totp_active when signed in', async () => {
		api.preview.mockResolvedValue(reply(200, OFFER));
		api.me.mockResolvedValue({ data: { totp_active: true } });
		const out = await load(
			loadEvent({ search: '?token=abc', user: { id: 'u1', accessToken: 'jwt' } })
		);
		expect(out).toMatchObject({ state: 'ready', signedIn: true, totpActive: true });
	});

	it('maps invalid_token to an error state', async () => {
		api.preview.mockResolvedValue(reply(400, undefined, { detail: 'RAW', code: 'invalid_token' }));
		const out = await load(loadEvent({ search: '?token=abc' }));
		expect(out).toMatchObject({ state: 'error' });
		expect((out as { message: string }).message).toContain('not valid any more');
		expect(JSON.stringify(out)).not.toContain('RAW');
	});
});

describe('accept action', () => {
	it('accepts with the bearer token and never echoes the code', async () => {
		api.accept.mockResolvedValue(reply(200, { completes_at: '2026-12-10T10:00:00Z' }));
		const out = await action('accept', {
			token: 'tok',
			acknowledge: 'on',
			otp: '123456',
			integrations: 'disconnect'
		});
		const call = api.accept.mock.calls[0][0];
		expect(call.body).toEqual({
			token: 'tok',
			acknowledge: true,
			disconnect_integrations: true,
			otp: '123456'
		});
		expect(call.headers).toEqual({ Authorization: 'Bearer jwt' });
		expect(out).toMatchObject({ success: true, done: 'accepted' });
		expect(JSON.stringify(out)).not.toContain('123456');
	});

	it('keeps the integrations by default and omits an empty otp', async () => {
		api.accept.mockResolvedValue(reply(200, { completes_at: null }));
		await action('accept', { token: 'tok', acknowledge: 'on', otp: '' });
		expect(api.accept.mock.calls[0][0].body).toEqual({
			token: 'tok',
			acknowledge: true,
			disconnect_integrations: false
		});
	});

	it('refuses without the acknowledgement and makes no API call', async () => {
		const out = await action('accept', { token: 'tok' });
		expect(out.status).toBe(400);
		expect(out.data?.code).toBe('acknowledgement_required');
		expect(api.accept).not.toHaveBeenCalled();
	});

	it('asks to sign in when signed out, with no API call', async () => {
		const out = await action('accept', { token: 'tok', acknowledge: 'on' }, null);
		expect(out.status).toBe(401);
		expect(out.data?.signInRequired).toBe(true);
		expect(api.accept).not.toHaveBeenCalled();
	});

	it('maps email_mismatch', async () => {
		api.accept.mockResolvedValue(reply(400, undefined, { detail: 'RAW', code: 'email_mismatch' }));
		const out = await action('accept', { token: 'tok', acknowledge: 'on' });
		expect(out.status).toBe(400);
		expect(out.data?.error).toContain('email addresses do not match');
		expect(JSON.stringify(out)).not.toContain('RAW');
	});

	it('maps invalid_otp and flags the code', async () => {
		api.accept.mockResolvedValue(reply(400, undefined, { detail: 'x', code: 'invalid_otp' }));
		const out = await action('accept', { token: 'tok', acknowledge: 'on', otp: '000000' });
		expect(out.data?.code).toBe('invalid_otp');
		expect(out.data?.error).toContain('two-factor code is not valid');
		expect(JSON.stringify(out)).not.toContain('000000');
	});

	it('maps a 429 totp_locked with the minutes from Retry-After', async () => {
		api.accept.mockResolvedValue(
			reply(429, undefined, { detail: 'locked', code: 'totp_locked' }, { 'Retry-After': '900' })
		);
		const out = await action('accept', { token: 'tok', acknowledge: 'on', otp: '000000' });
		expect(out.status).toBe(429);
		expect(out.data?.error).toMatch(/15/);
	});

	it('treats a 401 from the API as a sign-in request', async () => {
		api.accept.mockResolvedValue(reply(401, undefined, { detail: 'Unauthorized' }));
		const out = await action('accept', { token: 'tok', acknowledge: 'on' });
		expect(out.data?.signInRequired).toBe(true);
	});
});

describe('decline action', () => {
	it('posts the offer token to the cancel endpoint', async () => {
		api.cancel.mockResolvedValue(reply(204));
		const out = await action('decline', { token: 'offer-tok' }, null);
		expect(api.cancel.mock.calls[0][0].body).toEqual({ token: 'offer-tok' });
		expect(out).toMatchObject({ success: true, done: 'declined' });
	});

	it('maps invalid_token', async () => {
		api.cancel.mockResolvedValue(reply(400, undefined, { detail: 'x', code: 'invalid_token' }));
		const out = await action('decline', { token: 'offer-tok' });
		expect(out.status).toBe(400);
		expect(out.data?.error).toContain('not valid any more');
		expect(out.data?.action).toBe('decline');
	});
});

describe('offer headers', () => {
	const user = { id: 'u1', accessToken: 'jwt' };
	const ready = () => api.preview.mockResolvedValue(reply(200, OFFER));

	it.each([
		['no token, signed out', {}, () => undefined],
		['no token, signed in', { user }, () => undefined],
		['ready, signed out', { search: '?token=abc' }, ready],
		['ready, signed in', { search: '?token=abc', user }, ready],
		[
			'API refusal',
			{ search: '?token=abc' },
			() => api.preview.mockResolvedValue(reply(400, undefined, { code: 'invalid_token' }))
		],
		[
			'thrown preview error',
			{ search: '?token=abc' },
			() => api.preview.mockRejectedValue(new Error('down'))
		]
	])('sets both headers on the load: %s', async (_name, opts, arrange) => {
		arrange();
		const event = loadEvent(opts);
		await load(event);
		expect(event.setHeaders).toHaveBeenCalledExactlyOnceWith({
			'Cache-Control': 'no-store',
			'Referrer-Policy': 'strict-origin'
		});
	});

	const cases = [
		['accept', 200],
		['accept', 400],
		['decline', 204],
		['decline', 400]
	] as const;

	it.each(cases)(
		'native POST %s (%i): the action sets no header and the load does not throw',
		async (name, status) => {
			api.accept.mockResolvedValue(reply(status, { completes_at: null }, { detail: 'x' }));
			api.cancel.mockResolvedValue(reply(status, undefined, { detail: 'x' }));
			const { headers, setHeaders } = strictSetHeaders();
			await action(name, { token: 'tok', acknowledge: 'on' }, user, setHeaders);
			expect(setHeaders).not.toHaveBeenCalled();
			await load({
				...loadEvent({ search: `?/${name}`, user }),
				setHeaders
			});
			expect(headers).toEqual({ 'cache-control': 'no-store', 'referrer-policy': 'strict-origin' });
		}
	);
});
