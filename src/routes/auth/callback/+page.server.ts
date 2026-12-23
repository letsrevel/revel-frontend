import { fail, redirect, isRedirect, type Cookies } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { authOidcExchange } from '$lib/api/client';
import { establishSession, sessionPersistence } from '$lib/server/session';
import { completeOtpChallenge, isOtpChallenge } from '$lib/server/otp-challenge';
import { tokenPageHeaders } from '$lib/server/token-page-headers';
import { textField } from '$lib/server/form';
import { readOidcBinding } from '$lib/server/oidc-binding';
import { clearOidcFlow, OIDC_FLOW_COOKIE } from '$lib/server/oidc-flow';
import { pendingInvitationTarget } from '$lib/server/token-claim';
import { safeReturnUrl } from '$lib/utils/safe-redirect';
import { log } from '$lib/server/logger';
import * as m from '$lib/paraglide/messages.js';

const LOGIN_ERROR = '/login?error=oidc_state';

type ExchangeArgs = {
	token: string;
	cookies: Cookies;
	fetch: typeof fetch;
	locals: App.Locals;
	setHeaders: (headers: Record<string, string>) => void;
};

/**
 * Redeem the hand-off token: exchange it server-side for the normal
 * access/refresh pair, establish the session and redirect. Every path
 * redirects, except one: when the account has 2FA the exchange answers with a
 * temporary token, and the page renders the code step (the temp token lives
 * only in that form, never in a cookie or URL). IdP logins default to
 * persistent (remember-me). The exchange always gets the browser-binding
 * secret from its cookie (or `null`, so a refused token is still consumed);
 * the secret is never logged and the cookie is not deleted. Pending
 * invitations are not claimed here: the redirect goes to the invitation's
 * page, where the user confirms.
 */
async function redeem({ token, cookies, fetch, locals, setHeaders }: ExchangeArgs) {
	try {
		const { data, response } = await authOidcExchange({
			body: { token, binding: readOidcBinding(cookies) },
			fetch
		});

		if (!response?.ok || !data) {
			log.warning('oidc_exchange_rejected', { status: response?.status });
			throw redirect(303, LOGIN_ERROR);
		}

		if (isOtpChallenge(data)) {
			tokenPageHeaders(setHeaders);
			return {
				otp: {
					tempToken: data.token,
					returnUrl: safeReturnUrl('return_url' in data ? data.return_url : null)
				}
			};
		}

		if (!('access' in data) || !('refresh' in data)) {
			log.warning('oidc_exchange_unexpected_shape');
			throw redirect(303, LOGIN_ERROR);
		}

		establishSession(
			cookies,
			{ access: data.access, refresh: data.refresh },
			sessionPersistence(true, locals)
		);

		throw redirect(303, pendingInvitationTarget(cookies, safeReturnUrl(data.return_url)));
	} catch (err) {
		if (isRedirect(err)) {
			throw err;
		}
		log.error('oidc_exchange_error', { error: err });
		throw redirect(303, LOGIN_ERROR);
	}
}

/**
 * OIDC hand-off landing. The backend 302s the browser here with a 60 s
 * single-use JWT in `?token`. A GET must not sign anyone in on its own: a link
 * crafted by someone else would sign the visitor into the wrong account. So the
 * token is redeemed here only when the browser holds the `oidc_flow` cookie,
 * which `/auth/oidc/start/[provider]` sets for a same-origin start (a sign-in
 * started from this site, recently), and nobody is signed in yet. Otherwise
 * the page asks the user to confirm in a POST. The confirm card redeems only
 * on that POST, so an unconfirmed token is not consumed until it expires (about
 * 60 s); it stays useless without the browser-binding cookie that matches it.
 */
export const load: PageServerLoad = async ({
	url,
	request,
	cookies,
	fetch,
	locals,
	setHeaders
}) => {
	const token = url.searchParams.get('token');
	if (!token) {
		// A native form POST renders the page again with the action's URL, which has
		// no token: the action's result (the code step) is what the page shows.
		if (request.method === 'POST') return {};
		throw redirect(303, LOGIN_ERROR);
	}

	// No flow cookie, or someone is already signed in: ask before signing in
	// (and before replacing that session).
	if (!cookies.get(OIDC_FLOW_COOKIE) || locals.user) {
		tokenPageHeaders(setHeaders);
		// The OIDC token carries no email, so the account to be signed in cannot be named.
		return {
			confirm: {
				token,
				currentEmail: locals.user ? (locals.user.email ?? '') : null,
				expectedUser: locals.user?.id ?? ''
			}
		};
	}

	clearOidcFlow(cookies);
	return redeem({ token, cookies, fetch, locals, setHeaders });
};

export const actions = {
	exchange: async ({ request, fetch, cookies, locals, setHeaders }) => {
		const formData = await request.formData();
		const token = textField(formData, 'token');
		if (!token) {
			clearOidcFlow(cookies);
			throw redirect(303, LOGIN_ERROR);
		}
		// The session changed since the confirm step was shown (another tab signed
		// in or out): show the card again with the account that would be replaced.
		const current = locals.user?.id ?? '';
		if (textField(formData, 'expectedUser') !== current) {
			tokenPageHeaders(setHeaders);
			return {
				confirm: {
					token,
					currentEmail: locals.user ? (locals.user.email ?? '') : null,
					expectedUser: current
				}
			};
		}
		clearOidcFlow(cookies);
		return redeem({ token, cookies, fetch, locals, setHeaders });
	},

	otp: async ({ request, fetch, cookies, locals, setHeaders }) => {
		const formData = await request.formData();
		const tempToken = textField(formData, 'tempToken');
		// Hidden fields are attacker-controlled: validate the target again.
		const returnUrl = safeReturnUrl(textField(formData, 'returnUrl'));

		const result = await completeOtpChallenge(tempToken, textField(formData, 'code'), fetch);

		if (result.ok) {
			establishSession(
				cookies,
				{ access: result.access, refresh: result.refresh },
				sessionPersistence(true, locals)
			);
			throw redirect(303, pendingInvitationTarget(cookies, returnUrl));
		}

		// The temp token is spent after a wrong code or the lock: start over.
		if (result.kind === 'wrong') throw redirect(303, '/login?error=oidc_otp');
		if (result.kind === 'locked') throw redirect(303, '/login?error=oidc_otp_locked');
		if (result.kind === 'error') throw redirect(303, LOGIN_ERROR);

		// throttled / invalid_code_format: the token is intact, stay on the step.
		tokenPageHeaders(setHeaders);
		return fail(result.kind === 'throttled' ? 429 : 400, {
			errors: {
				code:
					result.kind === 'throttled'
						? m['totpLock.rateLimited']()
						: (result.message ?? m['authValidation.otpLength']())
			},
			tempToken,
			returnUrl,
			// The page renders the code step from `form.otp`: the confirm path has no load-driven otp.
			otp: { tempToken, returnUrl }
		});
	}
} satisfies Actions;
