import { authObtainTokenWithOtp } from '$lib/api/client';
import { otpSchema } from '$lib/schemas/auth';
import { classifyOtpFailure, totpLockedMessage } from '$lib/utils/totp-lock';
import { log } from '$lib/server/logger';

/** A temporary-token challenge: the sign-in is withheld until a TOTP code is given. */
export function isOtpChallenge(token: unknown): token is { token: string } {
	return (
		typeof token === 'object' &&
		token !== null &&
		!('access' in token) &&
		'token' in token &&
		typeof token.token === 'string'
	);
}

export type OtpChallengeResult =
	| { ok: true; access: string; refresh: string }
	| {
			ok: false;
			/**
			 * `invalid_code_format` and `throttled` keep the temp token (no code was
			 * checked). `wrong`, `locked` and `error` mean it may be spent.
			 */
			kind: 'invalid_code_format' | 'wrong' | 'locked' | 'throttled' | 'error';
			message?: string;
	  };

/**
 * Spend a temp token with a TOTP code. The backend burns the token on every
 * attempt that reaches the code check, so callers must not re-render it after
 * `wrong` / `locked`. Never logs the token or the code.
 */
export async function completeOtpChallenge(
	tempToken: string,
	code: string,
	fetchFn: typeof fetch
): Promise<OtpChallengeResult> {
	const parsed = otpSchema.safeParse({ code });
	if (!parsed.success) {
		return {
			ok: false,
			kind: 'invalid_code_format',
			message: parsed.error.issues[0]?.message
		};
	}
	if (!tempToken) return { ok: false, kind: 'error' };

	try {
		const response = await authObtainTokenWithOtp({
			body: { token: tempToken, otp: parsed.data.code },
			fetch: fetchFn
		});
		const data = response.data;
		if (response.response?.ok && data && 'access' in data && 'refresh' in data) {
			return { ok: true, access: data.access, refresh: data.refresh };
		}
		const failure = classifyOtpFailure(response.response, response.error);
		if (failure === 'locked') {
			return { ok: false, kind: 'locked', message: totpLockedMessage(response.response) };
		}
		if (failure === 'throttled') return { ok: false, kind: 'throttled' };
		if (failure === null && response.response?.status === 401) return { ok: false, kind: 'wrong' };
		log.warning('otp_challenge_rejected', { status: response.response?.status });
		return { ok: false, kind: 'error' };
	} catch (error) {
		log.error('otp_challenge_error', { error });
		return { ok: false, kind: 'error' };
	}
}

/** Read a text field from a form post; anything that is not a string is ''. */
export function textField(formData: FormData, name: string): string {
	const value = formData.get(name);
	return typeof value === 'string' ? value : '';
}

/** Headers for a page that renders a temp token: never cache it, never leak it by Referer. */
export function otpPageHeaders(setHeaders: (headers: Record<string, string>) => void): void {
	setHeaders({ 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
}
