import type { Cookies } from '@sveltejs/kit';
import * as m from '$lib/paraglide/messages.js';
import { fail, redirect, isRedirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { accountVerifyEmail } from '$lib/api/generated/sdk.gen';
import {
	getAccessTokenCookieOptions,
	getRefreshTokenCookieOptions,
	getRememberMeCookieOptions
} from '$lib/utils/cookies';
import { extractErrorMessage } from '$lib/utils/errors';
import { getApiFailure, linkTokenFailureMessage } from '$lib/server/api-result';
import { pendingInvitationTarget } from '$lib/server/token-claim';
import { log } from '$lib/server/logger';
import { sessionPersistence } from '$lib/server/session';
import { completeOtpChallenge, isOtpChallenge } from '$lib/server/otp-challenge';
import { tokenPageHeaders } from '$lib/server/token-page-headers';
import { textField } from '$lib/server/form';
import { resolveReturnTarget } from '$lib/server/tenant-canonical';
import { buildSeo } from '$lib/seo';
import { resolveLang } from '$lib/seo/server';
import { safeReturnUrl } from '$lib/utils/safe-redirect';
import { decodeJWT } from '$lib/utils/impersonation';

/**
 * Cookies and redirect for a freshly verified session.
 * Returns the custom-domain way back when there is one (#1070), otherwise
 * throws the redirect. `returnHost` / `returnUrl` are untrusted (query string
 * or hidden field) and re-validated here.
 */
async function finishVerifiedSession(
	cookies: Cookies,
	tokens: { access: string; refresh: string },
	fetchFn: typeof fetch,
	locals: { tenant?: unknown },
	returnHost: string | null | undefined,
	returnUrl: string | null | undefined
) {
	const { access, refresh } = tokens;

	log.debug('verify_setting_cookies');

	// Store tokens in httpOnly cookies
	if (access) {
		cookies.set('access_token', access, getAccessTokenCookieOptions());
	}

	if (refresh) {
		const persistence = sessionPersistence(true, locals);
		cookies.set('refresh_token', refresh, getRefreshTokenCookieOptions(persistence));
		// Every rotation reads this to keep the refresh cookie's lifetime (#1496).
		cookies.set(
			'remember_me',
			persistence === 'persistent' ? 'true' : 'false',
			getRememberMeCookieOptions(persistence)
		);
	}

	// Registered on a custom domain (#1070): offer the way back with an
	// explicit button, never an automatic redirect. An org owner can make
	// Revel send genuine emails to any address with their tenant Origin, so
	// auto-forwarding would hand the reader to an owner-controlled domain
	// without them choosing to go there. Token-free, query-free target.
	const returnTo = await resolveReturnTarget(returnHost, fetchFn);
	if (returnTo) return returnTo;

	// Back to where the user started when the verification link carries a
	// returnUrl (registration with `?returnUrl=`, BE #1023); the profile
	// page otherwise, so a new user can complete their profile. The link
	// is attacker-craftable, so the value goes through safeReturnUrl.
	// A pending invitation is never claimed here; its join page asks first.
	throw redirect(
		303,
		pendingInvitationTarget(cookies, safeReturnUrl(returnUrl, '/account/profile'))
	);
}

/** Address the link verifies, for DISPLAY ONLY. The server re-checks the token. */
function emailFromToken(token: string): string | null {
	const email = decodeJWT(token)?.email;
	return typeof email === 'string' && email ? email : null;
}

// Opening the link only shows a confirmation. The token is spent by the
// `verify` action (a POST), so a mail scanner or a stray GET cannot burn it,
// and a link cannot swap the visitor's session by itself.
export const load: PageServerLoad = async ({ url, request, locals, setHeaders }) => {
	const lang = resolveLang(request);
	const seo = buildSeo({ kind: 'auth', url, lang, page: 'verify', tenant: locals.tenant });
	const token = url.searchParams.get('token');

	if (!token) {
		return {
			seo,
			success: false,
			error: m['serverErrors.public.verificationTokenMissing']()
		};
	}

	tokenPageHeaders(setHeaders);
	return {
		seo,
		confirm: {
			token,
			returnUrl: url.searchParams.get('returnUrl') ?? '',
			returnHost: url.searchParams.get('return_host') ?? '',
			email: emailFromToken(token),
			currentEmail: locals.user ? (locals.user.email ?? '') : null,
			// The account the card names; the action checks it again on the click.
			expectedUser: locals.user?.id ?? ''
		}
	};
};

export const actions = {
	// Spends the emailed token. Runs on an explicit click, never on the GET.
	verify: async ({ request, fetch, cookies, locals, setHeaders }) => {
		const formData = await request.formData();
		const token = textField(formData, 'token');
		const returnUrl = textField(formData, 'returnUrl');
		const returnHost = textField(formData, 'returnHost');
		const failed = (error: string) => ({ success: false, error, returnUrl, returnHost });

		if (!token) return failed(m['serverErrors.public.verificationTokenMissing']());

		// The session changed since the card was shown (another tab signed in or
		// out): spend nothing, and show the card again with the account that
		// Continue would really replace.
		const current = locals.user?.id ?? '';
		if (textField(formData, 'expectedUser') !== current) {
			tokenPageHeaders(setHeaders);
			return {
				confirm: {
					token,
					returnUrl,
					returnHost,
					email: emailFromToken(token),
					currentEmail: locals.user ? (locals.user.email ?? '') : null,
					expectedUser: current
				}
			};
		}

		try {
			log.debug('verify_started');
			const response = await accountVerifyEmail({ body: { token }, fetch });
			log.debug('verify_response_received', { ok: response.response?.ok });

			if (response.response?.ok && response.data) {
				const tokens = response.data.token;

				// 2FA account: the email is verified, the session waits for the code.
				if (isOtpChallenge(tokens)) {
					tokenPageHeaders(setHeaders);
					return {
						success: true,
						error: null,
						otp: { tempToken: tokens.token },
						returnUrl,
						returnHost
					};
				}

				if (!('access' in tokens)) {
					return failed(m['serverErrors.public.invalidServerResponse']());
				}

				const returnTo = await finishVerifiedSession(
					cookies,
					tokens,
					fetch,
					locals,
					returnHost,
					returnUrl
				);
				return { success: true, error: null, returnTo, returnUrl, returnHost };
			}

			const failure = getApiFailure(response);
			if (failure) {
				// No response at all: never show the transport error text.
				if (failure.network) {
					return failed(m['serverErrors.public.unexpectedErrorVerification']());
				}
				// Only a 400 is a link-token refusal; 429 and 5xx never show raw detail.
				let error: string = m['serverErrors.public.verificationFailed']();
				if (failure.status === 400) {
					error = linkTokenFailureMessage(failure.body, {
						invalid: m['serverErrors.public.verificationTokenInvalid'](),
						expired: m['serverErrors.public.verificationTokenExpired'](),
						fallback: m['serverErrors.public.verificationFailed']()
					}).message;
				} else if (failure.status === 429) {
					error = m['serverErrors.public.tooManyAttempts']();
				}
				return failed(error);
			}

			return failed(m['serverErrors.public.invalidServerResponse']());
		} catch (error) {
			if (isRedirect(error)) throw error;
			log.error('verify_unexpected_error', { error });
			return failed(
				extractErrorMessage(error, m['serverErrors.public.unexpectedErrorVerification']())
			);
		}
	},

	// Second step of a verification that was answered with a 2FA challenge.
	otp: async ({ request, fetch, cookies, locals, setHeaders }) => {
		const formData = await request.formData();
		const tempToken = textField(formData, 'tempToken');
		const returnUrl = textField(formData, 'returnUrl');
		const returnHost = textField(formData, 'returnHost');

		const result = await completeOtpChallenge(tempToken, textField(formData, 'code'), fetch);

		if (result.ok) {
			try {
				const returnTo = await finishVerifiedSession(
					cookies,
					{ access: result.access, refresh: result.refresh },
					fetch,
					locals,
					returnHost,
					returnUrl
				);
				return { success: true, error: null, returnTo, returnUrl };
			} catch (error) {
				if (isRedirect(error)) throw error;
				log.error('verify_otp_finish_error', { error });
				return { success: true, otpRestart: true, returnUrl };
			}
		}

		// The temp token is spent: the email is verified, signing in is next.
		if (result.kind === 'wrong' || result.kind === 'locked' || result.kind === 'error') {
			return { success: true, otpRestart: true, returnUrl };
		}

		// throttled / invalid_code_format: the token is intact, stay on the step.
		tokenPageHeaders(setHeaders);
		return fail(result.kind === 'throttled' ? 429 : 400, {
			success: true,
			errors: {
				code:
					result.kind === 'throttled'
						? m['totpLock.rateLimited']()
						: (result.message ?? m['authValidation.otpLength']())
			},
			otp: { tempToken },
			returnUrl,
			returnHost
		});
	}
} satisfies Actions;
