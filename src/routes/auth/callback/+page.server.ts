import { fail, redirect, isRedirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { authOidcExchange } from '$lib/api/client';
import { establishSession, sessionRememberMe } from '$lib/server/session';
import { completeOtpChallenge, isOtpChallenge } from '$lib/server/otp-challenge';
import { dropClaimedEventToken } from '$lib/server/token-claim';
import { safeReturnUrl } from '$lib/utils/safe-redirect';
import { log } from '$lib/server/logger';
import * as m from '$lib/paraglide/messages.js';

/**
 * OIDC hand-off landing. The backend 302s the browser here with a 60 s
 * single-use JWT in `?token`; we exchange it server-side for the normal
 * access/refresh pair, establish the session and redirect. Every path
 * redirects, except one: when the account has 2FA the exchange answers with a
 * temporary token, and the page renders the code step (the temp token lives
 * only in that form, never in a cookie or URL). IdP logins default to
 * persistent (remember-me).
 */
export const load: PageServerLoad = async ({ url, cookies, fetch, locals, setHeaders }) => {
	const token = url.searchParams.get('token');
	if (!token) {
		throw redirect(303, '/login?error=oidc_state');
	}

	try {
		const { data, response } = await authOidcExchange({ body: { token }, fetch });

		if (!response?.ok || !data) {
			log.warning('oidc_exchange_rejected', { status: response?.status });
			throw redirect(303, '/login?error=oidc_state');
		}

		if (isOtpChallenge(data)) {
			setHeaders({ 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
			return {
				otp: {
					tempToken: data.token,
					returnUrl: safeReturnUrl('return_url' in data ? data.return_url : null)
				}
			};
		}

		if (!('access' in data) || !('refresh' in data)) {
			log.warning('oidc_exchange_unexpected_shape');
			throw redirect(303, '/login?error=oidc_state');
		}

		const claimResults = await establishSession(
			cookies,
			{ access: data.access, refresh: data.refresh },
			sessionRememberMe(true, locals),
			fetch
		);

		throw redirect(303, dropClaimedEventToken(safeReturnUrl(data.return_url), claimResults));
	} catch (err) {
		if (isRedirect(err)) {
			throw err;
		}
		log.error('oidc_exchange_error', { error: err });
		throw redirect(303, '/login?error=oidc_state');
	}
};

function textField(formData: FormData, name: string): string {
	const value = formData.get(name);
	return typeof value === 'string' ? value : '';
}

export const actions = {
	otp: async ({ request, fetch, cookies, locals, setHeaders }) => {
		const formData = await request.formData();
		const tempToken = textField(formData, 'tempToken');
		// Hidden fields are attacker-controlled: validate the target again.
		const returnUrl = safeReturnUrl(textField(formData, 'returnUrl'));

		const result = await completeOtpChallenge(tempToken, textField(formData, 'code'), fetch);

		if (result.ok) {
			const claimResults = await establishSession(
				cookies,
				{ access: result.access, refresh: result.refresh },
				sessionRememberMe(true, locals),
				fetch
			);
			throw redirect(303, dropClaimedEventToken(returnUrl, claimResults));
		}

		// The temp token is spent after a wrong code or the lock: start over.
		if (result.kind === 'wrong') throw redirect(303, '/login?error=oidc_otp');
		if (result.kind === 'locked') throw redirect(303, '/login?error=oidc_otp_locked');
		if (result.kind === 'error') throw redirect(303, '/login?error=oidc_state');

		// throttled / invalid_code_format: the token is intact, stay on the step.
		setHeaders({ 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
		return fail(result.kind === 'throttled' ? 429 : 400, {
			errors: {
				code:
					result.kind === 'throttled'
						? m['totpLock.rateLimited']()
						: (result.message ?? m['authValidation.otpLength']())
			},
			tempToken,
			returnUrl
		});
	}
} satisfies Actions;
