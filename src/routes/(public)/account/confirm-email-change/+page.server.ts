import { fail, type Cookies } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { accountEmailChangeConfirm, accountMe } from '$lib/api/generated/sdk.gen';
import { emailChangeConfirmSchema } from '$lib/schemas/auth';
import { getAccessTokenCookieOptions, getRefreshTokenCookieOptions } from '$lib/utils/cookies';
import {
	linkTokenRejection,
	emailChangeErrorCode,
	backendMessage
} from '$lib/utils/api-error-detail';
import { log } from '$lib/server/logger';
import { sessionPersistence } from '$lib/server/session';
import { completeOtpChallenge, isOtpChallenge } from '$lib/server/otp-challenge';
import { tokenPageHeaders } from '$lib/server/token-page-headers';
import { textField } from '$lib/server/form';
import * as m from '$lib/paraglide/messages.js';
import { resolveReturnTarget } from '$lib/server/tenant-canonical';

/**
 * Honour the user's existing remember_me preference so a non-remembered
 * (24 h) or tenant session-only login doesn't get silently upgraded to a 30-day persistent cookie after they
 * confirm an email change. Defaults to false if absent.
 */
function setSessionCookies(
	cookies: Cookies,
	tokens: { access?: string; refresh?: string },
	locals: { tenant?: unknown }
): void {
	const persistence = sessionPersistence(cookies.get('remember_me') === 'true', locals);
	if (tokens.access) {
		cookies.set('access_token', tokens.access, getAccessTokenCookieOptions());
	}
	if (tokens.refresh) {
		cookies.set('refresh_token', tokens.refresh, getRefreshTokenCookieOptions(persistence));
	}
}

// Unconditional: after a native POST the URL carries no token, but the page may
// still render the temp token of the 2FA step.
export const load: PageServerLoad = async ({ setHeaders }) => {
	tokenPageHeaders(setHeaders);
	return {};
};

// No setHeaders in the actions: a native POST runs the load in the same response,
// and SvelteKit throws when a header is set twice.
export const actions: Actions = {
	confirmEmailChange: async ({ request, cookies, fetch, locals }) => {
		const formData = await request.formData();
		const validation = emailChangeConfirmSchema.safeParse({
			token: formData.get('token')
		});

		if (!validation.success) {
			return fail(400, { errors: { form: 'invalid' } });
		}

		try {
			const response = await accountEmailChangeConfirm({
				body: { token: validation.data.token },
				fetch
			});

			if (response.response?.ok && response.data) {
				const tokens = response.data.token;
				const newEmail = response.data.user?.email ?? '';

				// The account has 2FA: the address change is applied, but the session
				// is withheld until the code is given. No cookies here; the temp token
				// lives only in the rendered form.
				if (isOtpChallenge(tokens)) {
					return {
						success: true,
						otp: { tempToken: tokens.token },
						new_email: newEmail,
						returnHost: formData.get('return_host')?.toString() ?? ''
					};
				}

				const pair = 'access' in tokens ? tokens : null;
				setSessionCookies(cookies, { access: pair?.access, refresh: pair?.refresh }, locals);

				// Started on a custom domain (#1070): its login is the way back (the
				// tenant host holds no session). Re-validated here.
				const returnTo = await resolveReturnTarget(formData.get('return_host')?.toString(), fetch);

				return {
					success: true,
					returnTo,
					new_email: newEmail,
					user: response.data.user,
					access_token: pair?.access ?? null
				};
			}

			const status = response.response?.status;

			if (status === 429) {
				return fail(429, { errors: { form: 'throttled' } });
			}

			// The link was used before: opening it again cannot help.
			if (status === 401) return fail(401, { errors: { form: 'used' } });

			if (status === 400) {
				// BE #1375: typed email-change refusals, each with its own copy. Checked
				// FIRST: a typed code always wins over linkTokenRejection's legacy
				// "Invalid token:" detail-prefix fallback, which only applies code-less.
				const changeCode = emailChangeErrorCode(response.error);
				if (changeCode === 'email_taken') return fail(400, { errors: { form: 'emailTaken' } });
				if (changeCode === 'email_change_superseded') {
					return fail(400, { errors: { form: 'superseded' } });
				}
				// BE #1373: typed link-token errors, each with its own copy.
				const { code, detail } = linkTokenRejection(response.error);
				if (code === 'token_expired') return fail(400, { errors: { form: 'expired' } });
				if (code === 'invalid_token') return fail(400, { errors: { form: 'invalid' } });
				// Code-less refusal (older backend, blacklisted token): the backend's
				// own detail. The shared client interceptor sends the UI locale as
				// Accept-Language, so it is already in the user's language.
				return fail(400, { errors: { form: detail ? 'detail' : 'invalid', detail } });
			}

			// 403: the new address was banned between request and confirm.
			if (status === 403) {
				const detail = backendMessage(response.error);
				return fail(403, { errors: { form: detail ? 'detail' : 'generic', detail } });
			}

			return fail(500, { errors: { form: 'generic' } });
		} catch (error) {
			log.error('email_change_confirm_error', { error });
			return fail(500, { errors: { form: 'generic' } });
		}
	},

	// Second step of an email change that was answered with a 2FA challenge.
	otp: async ({ request, cookies, fetch, locals }) => {
		const formData = await request.formData();
		const tempToken = textField(formData, 'tempToken');
		const newEmail = textField(formData, 'new_email');
		const returnHost = textField(formData, 'return_host');

		const result = await completeOtpChallenge(tempToken, textField(formData, 'code'), fetch);

		if (result.ok) {
			setSessionCookies(cookies, { access: result.access, refresh: result.refresh }, locals);
			let returnTo = null;
			try {
				returnTo = await resolveReturnTarget(returnHost, fetch);
			} catch (error) {
				log.error('email_change_otp_return_target_error', { error });
			}
			// The 2FA path has no user in the confirm reply: fetch it so the page can
			// refresh the signed-in user's address. A failure must not fail the action.
			let user: Awaited<ReturnType<typeof accountMe>>['data'];
			try {
				const me = await accountMe({
					headers: { Authorization: `Bearer ${result.access}` },
					fetch
				});
				user = me.data;
				if (me.error) log.error('email_change_otp_me_error', { status: me.response?.status });
			} catch (error) {
				log.error('email_change_otp_me_error', { error });
			}
			return {
				success: true,
				returnTo,
				new_email: newEmail,
				...(user ? { user } : {}),
				access_token: result.access
			};
		}

		// The temp token is spent: the address is changed, signing in is next.
		if (result.kind === 'wrong' || result.kind === 'locked' || result.kind === 'error') {
			return { success: true, otpRestart: true, new_email: newEmail };
		}

		// throttled / invalid_code_format: the token is intact, stay on the step.
		return fail(result.kind === 'throttled' ? 429 : 400, {
			success: true,
			otp: { tempToken },
			new_email: newEmail,
			returnHost,
			errors: {
				code:
					result.kind === 'throttled'
						? m['totpLock.rateLimited']()
						: (result.message ?? m['authValidation.otpLength']())
			}
		});
	}
};
