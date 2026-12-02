import { fail, type Actions } from '@sveltejs/kit';
import { accountEmailChangeRevert } from '$lib/api/generated/sdk.gen';
import { emailChangeConfirmSchema } from '$lib/schemas/auth';
import { emailChangeErrorCode, linkTokenRejection } from '$lib/utils/api-error-detail';
import { clearAuthCookies } from '$lib/server/auth-cookies';
import { log } from '$lib/server/logger';

/**
 * Undo an email change from the link sent to the OLD address. The page renders a
 * confirm button and never posts on load: mail scanners prefetch links.
 */
export const actions: Actions = {
	revert: async ({ request, cookies, fetch }) => {
		const formData = await request.formData();
		const validation = emailChangeConfirmSchema.safeParse({ token: formData.get('token') });
		if (!validation.success) {
			return fail(400, { errors: { form: 'invalid' } });
		}

		try {
			const response = await accountEmailChangeRevert({
				body: { token: validation.data.token },
				fetch
			});

			if (response.response?.ok) {
				// The backend ended every session: drop this browser's cookies too.
				clearAuthCookies(cookies);
				return { success: true };
			}

			const status = response.response?.status;
			if (status === 429) return fail(429, { errors: { form: 'throttled' } });
			if (status === 401) return fail(401, { errors: { form: 'used' } });

			if (status === 400) {
				// A typed code always wins; never branch on the translated detail.
				if (emailChangeErrorCode(response.error) === 'email_taken') {
					return fail(400, { errors: { form: 'emailTaken' } });
				}
				const { code } = linkTokenRejection(response.error);
				if (code === 'token_expired') return fail(400, { errors: { form: 'expired' } });
				return fail(400, { errors: { form: 'invalid' } });
			}

			return fail(500, { errors: { form: 'generic' } });
		} catch (error) {
			log.error('email_change_revert_error', { error });
			return fail(500, { errors: { form: 'generic' } });
		}
	}
};
