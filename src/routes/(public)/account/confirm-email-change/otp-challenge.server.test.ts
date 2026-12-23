import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('$lib/api/generated/sdk.gen', () => ({
	accountEmailChangeConfirm: vi.fn(),
	accountMe: vi.fn()
}));
vi.mock('$lib/api/client', () => ({ authObtainTokenWithOtp: vi.fn() }));
vi.mock('$lib/server/tenant-canonical', () => ({
	resolveReturnTarget: vi.fn().mockResolvedValue(null)
}));
vi.mock('$lib/utils/cookies', () => ({
	getAccessTokenCookieOptions: () => ({ path: '/' }),
	getRefreshTokenCookieOptions: () => ({ path: '/' }),
	getClientCookieOptions: () => ({ path: '/' })
}));
vi.mock('$lib/server/logger', () => ({
	log: { debug: vi.fn(), warning: vi.fn(), error: vi.fn() }
}));

import { accountEmailChangeConfirm, accountMe } from '$lib/api/generated/sdk.gen';
import { authObtainTokenWithOtp } from '$lib/api/client';
import { strictSetHeaders } from '$lib/test-utils/strict-set-headers';
import { load, actions } from './+page.server';
import { log } from '$lib/server/logger';

function args(fields: Record<string, string>) {
	const body = new FormData();
	for (const [k, v] of Object.entries(fields)) body.set(k, v);
	const cookies = { get: vi.fn(), set: vi.fn() };
	const setHeaders = vi.fn();
	return {
		cookies,
		setHeaders,
		event: {
			request: new Request('http://localhost/account/confirm-email-change', {
				method: 'POST',
				body
			}),
			cookies,
			fetch: vi.fn(),
			locals: { tenant: null },
			setHeaders
		}
	};
}

function otpReply(status: number, data?: unknown, error?: unknown) {
	vi.mocked(authObtainTokenWithOtp).mockResolvedValue({
		data,
		error,
		response: new Response(null, { status })
	} as never);
}

beforeEach(() => {
	vi.mocked(accountEmailChangeConfirm).mockReset();
	vi.mocked(authObtainTokenWithOtp).mockReset();
	vi.mocked(accountMe).mockReset();
});

describe('confirm-email-change 2FA challenge', () => {
	it('returns the challenge and sets no cookies', async () => {
		vi.mocked(accountEmailChangeConfirm).mockResolvedValue({
			response: { ok: true, status: 200 },
			data: { token: { token: 'tmp-1', type: 'otp' }, user: { email: 'new@example.com' } }
		} as never);
		const a = args({ token: 'tok-123', return_host: 'h.example' });
		const result = await actions.confirmEmailChange(a.event as never);
		expect(result).toMatchObject({
			success: true,
			otp: { tempToken: 'tmp-1' },
			new_email: 'new@example.com',
			returnHost: 'h.example'
		});
		expect(a.cookies.set).not.toHaveBeenCalled();
		expect(a.setHeaders).not.toHaveBeenCalled();
	});

	it('sets the cookies after the right code', async () => {
		otpReply(200, { access: 'a2', refresh: 'r2' });
		const a = args({ tempToken: 'tmp-1', code: '123456', new_email: 'new@example.com' });
		const result = await actions.otp(a.event as never);
		expect(result).toMatchObject({
			success: true,
			new_email: 'new@example.com',
			access_token: 'a2'
		});
		expect(a.cookies.set).toHaveBeenCalledWith('access_token', 'a2', expect.anything());
		expect(a.cookies.set).toHaveBeenCalledWith('refresh_token', 'r2', expect.anything());
	});

	it('returns the fresh user from /me after the right code', async () => {
		otpReply(200, { access: 'a2', refresh: 'r2' });
		vi.mocked(accountMe).mockResolvedValue({ data: { email: 'new@example.com' } } as never);
		const a = args({ tempToken: 'tmp-1', code: '123456', new_email: 'new@example.com' });
		const result = await actions.otp(a.event as never);
		expect(result).toMatchObject({ success: true, user: { email: 'new@example.com' } });
		expect(accountMe).toHaveBeenCalledWith(
			expect.objectContaining({ headers: { Authorization: 'Bearer a2' } })
		);
	});

	it('still succeeds, without a user, when /me fails', async () => {
		otpReply(200, { access: 'a2', refresh: 'r2' });
		vi.mocked(accountMe).mockRejectedValue(new Error('boom'));
		const a = args({ tempToken: 'tmp-1', code: '123456', new_email: 'new@example.com' });
		const result = (await actions.otp(a.event as never)) as Record<string, unknown>;
		expect(result).toMatchObject({ success: true, access_token: 'a2' });
		expect(result.user).toBeUndefined();
		expect(a.cookies.set).toHaveBeenCalledWith('access_token', 'a2', expect.anything());
	});

	it('logs (without tokens) when /me answers with an error', async () => {
		vi.mocked(log.error).mockClear();
		otpReply(200, { access: 'a2', refresh: 'r2' });
		vi.mocked(accountMe).mockResolvedValue({
			data: undefined,
			error: { detail: 'down' },
			response: { status: 500 }
		} as never);
		const a = args({ tempToken: 'tmp-1', code: '123456', new_email: 'new@example.com' });
		const result = (await actions.otp(a.event as never)) as Record<string, unknown>;
		expect(result).toMatchObject({ success: true, access_token: 'a2' });
		expect(result.user).toBeUndefined();
		expect(log.error).toHaveBeenCalledWith('email_change_otp_me_error', { status: 500 });
		const logged = JSON.stringify(vi.mocked(log.error).mock.calls);
		for (const secret of ['a2', 'r2', 'tmp-1']) expect(logged).not.toContain(secret);
	});

	it('asks to sign in again after a wrong code, with no cookies', async () => {
		otpReply(401, undefined, { detail: 'no' });
		const a = args({ tempToken: 'tmp-1', code: '123456', new_email: 'new@example.com' });
		const result = await actions.otp(a.event as never);
		expect(result).toMatchObject({ success: true, otpRestart: true, new_email: 'new@example.com' });
		expect(a.cookies.set).not.toHaveBeenCalled();
	});

	it('stays on the step on a plain rate limit', async () => {
		otpReply(429, undefined, { detail: 'slow' });
		const a = args({ tempToken: 'tmp-1', code: '123456', new_email: 'n@e.com' });
		const result = await actions.otp(a.event as never);
		expect(result).toMatchObject({ status: 429, data: { otp: { tempToken: 'tmp-1' } } });
		expect(a.setHeaders).not.toHaveBeenCalled();
	});
});

describe('confirm-email-change headers', () => {
	function loadEvent(search: string, setHeaders: (headers: Record<string, string>) => void) {
		return {
			url: new URL(`http://localhost/account/confirm-email-change${search}`),
			setHeaders
		} as unknown as Parameters<typeof load>[0];
	}

	it.each(['?token=tok-123', ''])('sets both headers on the load (%j)', async (search) => {
		const setHeaders = vi.fn();
		expect(await load(loadEvent(search, setHeaders))).toEqual({});
		expect(setHeaders).toHaveBeenCalledExactlyOnceWith({
			'Cache-Control': 'no-store',
			'Referrer-Policy': 'strict-origin'
		});
	});

	it('native POST of the confirm step (2FA challenge) then load does not throw', async () => {
		vi.mocked(accountEmailChangeConfirm).mockResolvedValue({
			response: { ok: true, status: 200 },
			data: { token: { token: 'tmp-1', type: 'otp' }, user: { email: 'n@e.com' } }
		} as never);
		const { headers, setHeaders } = strictSetHeaders();
		const a = args({ token: 'tok-123' });
		await actions.confirmEmailChange({ ...a.event, setHeaders } as never);
		await load(loadEvent('?/confirmEmailChange', setHeaders));
		expect(headers).toEqual({ 'cache-control': 'no-store', 'referrer-policy': 'strict-origin' });
	});

	it('native POST of a throttled code then load does not throw', async () => {
		otpReply(429, undefined, { detail: 'slow' });
		const { headers, setHeaders } = strictSetHeaders();
		const a = args({ tempToken: 'tmp-1', code: '123456', new_email: 'n@e.com' });
		await actions.otp({ ...a.event, setHeaders } as never);
		await load(loadEvent('?/otp', setHeaders));
		expect(headers).toEqual({ 'cache-control': 'no-store', 'referrer-policy': 'strict-origin' });
	});
});
