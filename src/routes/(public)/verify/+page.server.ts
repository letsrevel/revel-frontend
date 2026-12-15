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
import {
	claimPendingTokens,
	dropClaimedEventToken,
	setClaimFlashCookie,
	type ClaimResults
} from '$lib/server/token-claim';
import { log } from '$lib/server/logger';
import { sessionRememberMe } from '$lib/server/session';
import { completeOtpChallenge, isOtpChallenge, otpPageHeaders } from '$lib/server/otp-challenge';
import { textField } from '$lib/server/form';
import { resolveReturnTarget } from '$lib/server/tenant-canonical';
import { buildSeo } from '$lib/seo';
import { resolveLang } from '$lib/seo/server';
import { safeReturnUrl } from '$lib/utils/safe-redirect';

/**
 * Cookies, invitation-token claim and redirect for a freshly verified session.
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
		const rememberMe = sessionRememberMe(true, locals);
		cookies.set('refresh_token', refresh, getRefreshTokenCookieOptions(rememberMe));
		// Every rotation reads this to keep the refresh cookie's lifetime (#1496).
		cookies.set(
			'remember_me',
			rememberMe ? 'true' : 'false',
			getRememberMeCookieOptions(rememberMe)
		);
	}

	// Attempt to claim any pending invitation tokens
	// This is done silently - failures won't interrupt the verification flow
	let claimResults: ClaimResults = {};
	if (access) {
		claimResults = await claimPendingTokens(cookies, access, fetchFn);
		setClaimFlashCookie(cookies, claimResults);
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
	throw redirect(
		303,
		dropClaimedEventToken(safeReturnUrl(returnUrl, '/account/profile'), claimResults)
	);
}

export const load: PageServerLoad = async ({
	url,
	request,
	fetch,
	cookies,
	locals,
	setHeaders
}) => {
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

	try {
		log.debug('verify_started');

		// Verify the email token
		const response = await accountVerifyEmail({
			body: { token },
			fetch
		});

		log.debug('verify_response_received', { ok: response.response?.ok });

		// Check response status - API client returns { data } on success, { error } on failure
		if (response.response?.ok && response.data) {
			const tokens = response.data.token;

			// The account has 2FA: the email is verified, but the session is
			// withheld until the code is given. No cookies are set here; the temp
			// token lives only in the rendered form.
			if (isOtpChallenge(tokens)) {
				otpPageHeaders(setHeaders);
				return {
					seo,
					success: true,
					error: null,
					otp: { tempToken: tokens.token },
					returnUrl: url.searchParams.get('returnUrl') ?? '',
					returnHost: url.searchParams.get('return_host') ?? ''
				};
			}

			if (!('access' in tokens)) {
				return {
					seo,
					success: false,
					error: m['serverErrors.public.invalidServerResponse']()
				};
			}

			const returnTo = await finishVerifiedSession(
				cookies,
				tokens,
				fetch,
				locals,
				url.searchParams.get('return_host'),
				url.searchParams.get('returnUrl')
			);
			return { seo, success: true, error: null, returnTo };
		}

		// If response was not ok, handle the error
		const failure = getApiFailure(response);
		if (failure) {
			// No response at all: never show the transport error text.
			if (failure.network) {
				return {
					seo,
					success: false,
					error: m['serverErrors.public.unexpectedErrorVerification']()
				};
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
			return { seo, success: false, error };
		}

		// Neither data nor error (shouldn't happen)
		return {
			seo,
			success: false,
			error: m['serverErrors.public.invalidServerResponse']()
		};
	} catch (error) {
		// Re-throw redirects immediately
		if (isRedirect(error)) {
			throw error;
		}

		// Log unexpected errors
		log.error('verify_unexpected_error', { error });
		const errorMessage = extractErrorMessage(
			error,
			m['serverErrors.public.unexpectedErrorVerification']()
		);
		return {
			seo,
			success: false,
			error: errorMessage
		};
	}
};

export const actions = {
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
		otpPageHeaders(setHeaders);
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
