import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('$lib/api/client', () => ({
	otpSetupOtp: vi.fn(),
	otpEnableOtp: vi.fn(),
	otpDisableOtp: vi.fn(),
	accountMe: vi.fn(),
	accountEmailChangeRequest: vi.fn()
}));

import { otpEnableOtp, otpDisableOtp } from '$lib/api/client';
import { actions } from './+page.server';

type ActionEvent = Parameters<NonNullable<(typeof actions)['verify']>>[0];

function event(
	fields: Record<string, string> = { code: '123456', password: 'pw-123' }
): ActionEvent {
	return {
		request: new Request('https://example.test/account/security', {
			method: 'POST',
			body: new URLSearchParams(fields)
		}),
		cookies: { get: () => 'token' }
	} as unknown as ActionEvent;
}

type Result = {
	status: number;
	data: {
		errors: { code: string; password?: string; form?: string };
		totpLocked?: boolean;
		passwordLocked?: boolean;
		impersonated?: boolean;
		retryAfterSeconds?: number;
	};
};

const lockedResponse = {
	response: { ok: false, status: 429, headers: new Headers({ 'Retry-After': '300' }) },
	error: { detail: 'x', code: 'totp_locked' }
};
const throttledResponse = {
	response: { ok: false, status: 429, headers: new Headers() },
	error: { detail: 'Too many requests' }
};
const wrongCode = {
	response: { ok: false, status: 403, headers: new Headers() },
	error: { detail: 'Invalid OTP' }
};

beforeEach(() => {
	vi.mocked(otpEnableOtp).mockReset();
	vi.mocked(otpDisableOtp).mockReset();
});

describe.each([
	['verify', otpEnableOtp],
	['disable', otpDisableOtp]
] as const)('%s action', (name, api) => {
	const run = (fields?: Record<string, string>) =>
		(actions[name] as (e: ActionEvent) => Promise<Result>)(event(fields));

	it('totp_locked -> 429 with the paused message and totpLocked flag', async () => {
		vi.mocked(api).mockResolvedValue(lockedResponse as never);
		const result = await run();
		expect(result.status).toBe(429);
		expect(result.data.totpLocked).toBe(true);
		expect(result.data.errors.code).toBe(
			'Two-factor verification is paused for your security. Try again in 5 minutes.'
		);
		expect((result.data as { retryAfterSeconds?: number }).retryAfterSeconds).toBe(300);
	});

	it('429 without code -> generic rate limit, input stays enabled', async () => {
		vi.mocked(api).mockResolvedValue(throttledResponse as never);
		const result = await run();
		expect(result.status).toBe(429);
		expect(result.data.totpLocked).toBeUndefined();
		expect(result.data.errors.code).toBeTruthy();
	});

	it('a wrong code keeps the existing 403', async () => {
		vi.mocked(api).mockResolvedValue(wrongCode as never);
		const result = await run();
		expect(result.status).toBe(403);
		expect(result.data.totpLocked).toBeUndefined();
	});

	it('sends the password with the code in the body', async () => {
		vi.mocked(api).mockResolvedValue({ data: { id: 'u' } } as never);
		await run();
		expect(vi.mocked(api).mock.calls[0][0]?.body).toEqual({ otp: '123456', password: 'pw-123' });
	});

	it('a missing password is a 400 field error and makes no API call', async () => {
		const result = await run({ code: '123456' });
		expect(result.status).toBe(400);
		expect(result.data.errors.password).toBeTruthy();
		expect(api).not.toHaveBeenCalled();
		const empty = await run({ code: '123456', password: '' });
		expect(empty.status).toBe(400);
		expect(api).not.toHaveBeenCalled();
	});

	it('a 400 from the backend lands on the right field for the action', async () => {
		vi.mocked(api).mockResolvedValue({
			response: { ok: false, status: 400, headers: new Headers() },
			error: { detail: 'Backend detail.' }
		} as never);
		const result = await run();
		expect(result.status).toBe(400);
		if (name === 'verify') {
			// Enable: a 400 can be "already enabled", which is not a password problem.
			expect(result.data.errors.form).toBe('Backend detail.');
			expect(result.data.errors.password).toBeUndefined();
		} else {
			expect(result.data.errors.password).toBe('Backend detail.');
			expect(result.data.errors.form).toBeUndefined();
		}
	});

	it('password_locked -> 429 lock result with retryAfterSeconds', async () => {
		vi.mocked(api).mockResolvedValue({
			response: { ok: false, status: 429, headers: new Headers({ 'Retry-After': '600' }) },
			error: { detail: 'x', code: 'password_locked' }
		} as never);
		const result = await run();
		expect(result.status).toBe(429);
		expect(result.data.passwordLocked).toBe(true);
		expect(result.data.totpLocked).toBeUndefined();
		expect(result.data.retryAfterSeconds).toBe(600);
		expect(result.data.errors.password).toContain('10 minutes');
	});

	it('403 impersonated_session shows the impersonation message, not the invalid-code one', async () => {
		vi.mocked(api).mockResolvedValue({
			response: { ok: false, status: 403, headers: new Headers() },
			error: { detail: 'nope', code: 'impersonated_session' }
		} as never);
		const result = await run();
		expect(result.status).toBe(403);
		expect(result.data.impersonated).toBe(true);
		expect(result.data.errors.form).toMatch(/impersonating/i);
		expect(result.data.errors.code).toBeUndefined();
	});
});

describe('requestEmailChange early failures carry the emailChange marker', () => {
	const requestEmailChange = actions.requestEmailChange as NonNullable<
		(typeof actions)['requestEmailChange']
	>;

	function reqEvent(token: string | undefined, fields: Record<string, string>) {
		return {
			request: new Request('https://example.test/account/security', {
				method: 'POST',
				body: new URLSearchParams(fields)
			}),
			cookies: { get: () => token },
			fetch: vi.fn()
		} as unknown as Parameters<NonNullable<(typeof actions)['requestEmailChange']>>[0];
	}

	it('401 without an access token', async () => {
		const result = (await requestEmailChange(reqEvent(undefined, {}))) as unknown as {
			status: number;
			data: { emailChange?: { failed: boolean } };
		};
		expect(result.status).toBe(401);
		expect(result.data.emailChange).toEqual({ failed: true });
	});

	it('400 on a validation error', async () => {
		const result = (await requestEmailChange(
			reqEvent('token', { new_email: 'nope', password: '' })
		)) as unknown as { status: number; data: { emailChange?: { failed: boolean } } };
		expect(result.status).toBe(400);
		expect(result.data.emailChange).toEqual({ failed: true });
	});
});
