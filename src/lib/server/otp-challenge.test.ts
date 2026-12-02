import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('$lib/api/client', () => ({ authObtainTokenWithOtp: vi.fn() }));
vi.mock('$lib/server/logger', () => ({
	log: { debug: vi.fn(), warning: vi.fn(), error: vi.fn() }
}));

import { authObtainTokenWithOtp } from '$lib/api/client';
import { log } from '$lib/server/logger';
import { completeOtpChallenge, isOtpChallenge } from './otp-challenge';

const mocked = vi.mocked(authObtainTokenWithOtp);
const f = vi.fn() as unknown as typeof fetch;

function reply(status: number, data?: unknown, error?: unknown, headers?: HeadersInit) {
	mocked.mockResolvedValue({
		data,
		error,
		response: new Response(null, { status, headers })
	} as never);
}

beforeEach(() => {
	mocked.mockReset();
	vi.mocked(log.warning).mockClear();
	vi.mocked(log.error).mockClear();
});

describe('isOtpChallenge', () => {
	it('accepts a temp token object', () => {
		expect(isOtpChallenge({ token: 't', type: 'otp' })).toBe(true);
		expect(isOtpChallenge({ token: 't' })).toBe(true);
	});
	it('rejects a token pair and junk', () => {
		expect(isOtpChallenge({ access: 'a', refresh: 'r' })).toBe(false);
		expect(isOtpChallenge({ access: 'a', token: 't' })).toBe(false);
		expect(isOtpChallenge(null)).toBe(false);
		expect(isOtpChallenge(undefined)).toBe(false);
		expect(isOtpChallenge({ token: 5 })).toBe(false);
	});
});

describe('completeOtpChallenge', () => {
	it('returns the pair on success', async () => {
		reply(200, { access: 'a', refresh: 'r' });
		expect(await completeOtpChallenge('tmp', '123456', f)).toEqual({
			ok: true,
			access: 'a',
			refresh: 'r'
		});
		expect(mocked.mock.calls[0][0]).toMatchObject({ body: { token: 'tmp', otp: '123456' } });
	});
	it('rejects a malformed code without calling the API', async () => {
		const r = await completeOtpChallenge('tmp', '12', f);
		expect(r).toMatchObject({ ok: false, kind: 'invalid_code_format' });
		expect(mocked).not.toHaveBeenCalled();
	});
	it('maps 401 to wrong', async () => {
		reply(401, undefined, { detail: 'x' });
		expect(await completeOtpChallenge('tmp', '123456', f)).toMatchObject({ kind: 'wrong' });
	});
	it('maps 429 totp_locked to locked with a message', async () => {
		reply(429, undefined, { code: 'totp_locked' }, { 'Retry-After': '120' });
		const r = await completeOtpChallenge('tmp', '123456', f);
		expect(r).toMatchObject({ ok: false, kind: 'locked' });
		expect(r.ok === false && r.message).toBeTruthy();
	});
	it('maps a plain 429 to throttled', async () => {
		reply(429, undefined, { detail: 'slow' });
		expect(await completeOtpChallenge('tmp', '123456', f)).toMatchObject({ kind: 'throttled' });
	});
	it('maps password_locked and 500 to error', async () => {
		reply(429, undefined, { code: 'password_locked' });
		expect(await completeOtpChallenge('tmp', '123456', f)).toMatchObject({ kind: 'error' });
		reply(500, undefined, {});
		expect(await completeOtpChallenge('tmp', '123456', f)).toMatchObject({ kind: 'error' });
	});
	it('maps a thrown error to error and never logs the token or code', async () => {
		mocked.mockRejectedValue(new TypeError('fetch failed'));
		expect(await completeOtpChallenge('SECRET-TMP', '987654', f)).toMatchObject({ kind: 'error' });
		const logged = JSON.stringify([
			...vi.mocked(log.error).mock.calls,
			...vi.mocked(log.warning).mock.calls
		]);
		expect(logged).not.toContain('SECRET-TMP');
		expect(logged).not.toContain('987654');
	});
});

describe('otpPageHeaders', () => {
	it('sets no-store and no-referrer', async () => {
		const { otpPageHeaders } = await import('./otp-challenge');
		const setHeaders = vi.fn();
		otpPageHeaders(setHeaders);
		expect(setHeaders).toHaveBeenCalledWith({
			'Cache-Control': 'no-store',
			'Referrer-Policy': 'no-referrer'
		});
	});
});
