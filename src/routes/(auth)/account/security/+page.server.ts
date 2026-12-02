import * as m from '$lib/paraglide/messages.js';
import { fail, type Actions, type RequestEvent } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import {
	otpSetupOtp,
	otpEnableOtp,
	otpDisableOtp,
	accountMe,
	accountEmailChangeRequest
} from '$lib/api/client';
import { z } from 'zod';
import { extractErrorMessage } from '$lib/utils/errors';
import {
	classifyOtpFailure,
	passwordLockedMessage,
	retryAfterToSeconds,
	totpLockedMessage
} from '$lib/utils/totp-lock';
import { isImpersonatedSessionError } from '$lib/utils/impersonation';
import { emailChangeRequestSchema } from '$lib/schemas/auth';
import { log } from '$lib/server/logger';
import { plainOrNull } from '$lib/utils/plain-data';

/**
 * Map a 429 from the enable/disable OTP routes: `totp_locked` is the
 * per-account failure lock (the page disables the code input), a 429 without
 * the code is the ordinary rate limit. Returns null for anything else.
 */
function otpRateFailure(response: Response | undefined, error: unknown) {
	const kind = classifyOtpFailure(response, error);
	if (kind === 'passwordLocked') {
		return fail(429, {
			errors: { password: passwordLockedMessage(response) },
			passwordLocked: true,
			retryAfterSeconds: retryAfterToSeconds(response?.headers?.get('Retry-After'))
		});
	}
	if (kind === 'locked') {
		return fail(429, {
			errors: { code: totpLockedMessage(response) },
			totpLocked: true,
			// Seconds until the lock lifts, so the page can re-enable code entry.
			retryAfterSeconds: retryAfterToSeconds(response?.headers?.get('Retry-After'))
		});
	}
	if (kind === 'throttled') {
		return fail(429, { errors: { code: m['totpLock.rateLimited']() } });
	}
	return null;
}

/** Not allowed in an impersonated (admin) session: its own message, never "invalid code". */
function impersonatedFailure() {
	return fail(403, {
		errors: { form: m['impersonation.actionUnavailable']() },
		impersonated: true
	});
}

/**
 * Validate the form (6-digit code + non-empty password), call the confirm
 * route and map every answer. `enable` and `disable` share this, so a new
 * backend answer is handled in both.
 */
async function confirmOtp<S extends object>(
	{ request, cookies }: Pick<RequestEvent, 'request' | 'cookies'>,
	call: typeof otpEnableOtp,
	opts: {
		success: S;
		failedMessage: string;
		logName: string;
		/**
		 * Where a backend 400 is shown. Disable: a 400 means the password was
		 * wrong or unusable, so 'password'. Enable: a 400 can also be "2FA is
		 * already on" (no code to branch on), which is not a password problem,
		 * so 'form'.
		 */
		badRequestField: 'password' | 'form';
	}
) {
	const accessToken = cookies.get('access_token');

	if (!accessToken) {
		return fail(401, { errors: { form: m['serverErrors.common.unauthorized']() } });
	}

	const formData = await request.formData();
	const code = formData.get('code') as string;
	const password = formData.get('password');

	const codeSchema = z.string().length(6, m['serverErrors.account.codeMustBe6Digits']());
	const validation = codeSchema.safeParse(code);

	if (!validation.success) {
		return fail(400, {
			errors: { code: validation.error.issues[0].message }
		});
	}

	if (typeof password !== 'string' || password.length === 0) {
		return fail(400, { errors: { password: m['totpLock.passwordRequired']() } });
	}

	try {
		const response = await call({
			body: { otp: validation.data, password },
			headers: { Authorization: `Bearer ${accessToken}` }
		});

		if (response.data) return opts.success;

		const status = response.response?.status;

		// Before the generic 403 branch: an impersonated session is also a 403.
		if (isImpersonatedSessionError(response.error)) return impersonatedFailure();

		const rateFailure = otpRateFailure(response.response, response.error);
		if (rateFailure) return rateFailure;

		if (response.error) {
			// The backend detail is already localized; see `badRequestField`.
			if (status === 400) {
				const message = extractErrorMessage(response.error, m['totpLock.passwordRejected']());
				return fail(400, {
					errors: { [opts.badRequestField]: message } as Record<string, string>
				});
			}
			return fail(403, {
				errors: {
					code: extractErrorMessage(response.error, m['serverErrors.account.invalidCodeTryAgain']())
				}
			});
		}

		return fail(500, { errors: { code: opts.failedMessage } });
	} catch (error) {
		log.error(opts.logName, { error });
		const errorMessage = extractErrorMessage(error, m['serverErrors.account.unexpectedError']());
		return fail(500, { errors: { code: errorMessage } });
	}
}

/**
 * Load current user's 2FA status
 * Fetches fresh user data from the API to ensure totp_active is up-to-date
 */
export const load: PageServerLoad = async ({ cookies, depends }) => {
	depends('app:user');

	const accessToken = cookies.get('access_token');

	if (!accessToken) {
		return {
			totpActive: false,
			user: null
		};
	}

	try {
		const { data } = await accountMe({
			headers: {
				Authorization: `Bearer ${accessToken}`
			}
		});

		return {
			totpActive: data?.totp_active || false,
			user: plainOrNull(data)
		};
	} catch (error) {
		log.error('security_user_fetch_failed', { error });
		return {
			totpActive: false,
			user: null
		};
	}
};

/**
 * Form actions for 2FA management
 */
export const actions: Actions = {
	/**
	 * Get TOTP provisioning URI to set up 2FA
	 */
	setup: async ({ cookies }) => {
		const accessToken = cookies.get('access_token');

		if (!accessToken) {
			return fail(401, { errors: { form: m['serverErrors.common.unauthorized']() } });
		}

		try {
			log.debug('totp_setup_started');
			const response = await otpSetupOtp({
				headers: {
					Authorization: `Bearer ${accessToken}`
				}
			});

			log.debug('totp_setup_response_received');

			if (response.data) {
				log.debug('totp_setup_succeeded');
				// Backend returns 'uri', not 'provisioning_uri'
				const result = {
					success: true,
					provisioningUri: response.data.uri
				};
				log.debug('totp_setup_result_ready');
				return result;
			}

			if (isImpersonatedSessionError(response.error)) return impersonatedFailure();

			if (response.error) {
				log.warning('totp_setup_error_response');
				const errorMessage = extractErrorMessage(
					response.error,
					m['serverErrors.account.setup2faAlreadyEnabled']()
				);
				return fail(400, {
					errors: { form: errorMessage }
				});
			}

			log.error('totp_setup_empty_response');
			return fail(500, {
				errors: { form: m['serverErrors.account.setup2faFailed']() }
			});
		} catch (error) {
			log.error('totp_setup_failed', { error });
			const errorMessage = extractErrorMessage(error, m['serverErrors.account.unexpectedError']());
			return fail(500, {
				errors: { form: errorMessage }
			});
		}
	},

	/**
	 * Verify TOTP code (and the account password) and activate 2FA
	 */
	verify: (event: RequestEvent) =>
		confirmOtp(event, otpEnableOtp, {
			success: {
				success: true,
				verified: true,
				message: m['serverErrors.account.twoFaEnabled']()
			},
			failedMessage: m['serverErrors.account.verifyCodeFailed'](),
			logName: 'totp_verify_failed',
			badRequestField: 'form'
		}),

	/**
	 * Disable 2FA after verifying the current TOTP code and the account password
	 */
	disable: (event: RequestEvent) =>
		confirmOtp(event, otpDisableOtp, {
			success: {
				success: true,
				disabled: true,
				message: m['serverErrors.account.twoFaDisabled']()
			},
			failedMessage: m['serverErrors.account.disable2faFailed'](),
			logName: 'totp_disable_failed',
			badRequestField: 'password'
		}),

	/**
	 * Request a self-served email change.
	 *
	 * Backend returns 200 with a ResponseMessage on success (and also on the
	 * silent globally-banned no-op — we treat that as success because the BE
	 * deliberately doesn't distinguish, to avoid signalling ban presence).
	 */
	requestEmailChange: async ({ request, cookies, fetch }) => {
		const accessToken = cookies.get('access_token');

		if (!accessToken) {
			return fail(401, {
				errors: { form: m['serverErrors.common.unauthorized']() },
				emailChange: { failed: true }
			});
		}

		const formData = await request.formData();
		const validation = emailChangeRequestSchema.safeParse({
			new_email: formData.get('new_email'),
			password: formData.get('password')
		});

		if (!validation.success) {
			const errors: Record<string, string> = {};
			validation.error.issues.forEach((e) => {
				if (e.path[0]) errors[e.path[0].toString()] = e.message;
			});
			return fail(400, { errors, emailChange: { failed: true } });
		}

		try {
			const response = await accountEmailChangeRequest({
				body: {
					new_email: validation.data.new_email,
					password: validation.data.password
				},
				headers: {
					Authorization: `Bearer ${accessToken}`,
					'Accept-Language': 'en'
				},
				// event.fetch so handleFetch forwards the tenant Origin (#1070)
				fetch
			});

			if (response.response?.ok) {
				return {
					success: true,
					emailChange: {
						new_email: validation.data.new_email
					}
				};
			}

			if (isImpersonatedSessionError(response.error)) {
				return fail(403, {
					errors: { form: m['impersonation.actionUnavailable']() },
					impersonated: true,
					emailChange: { failed: true }
				});
			}

			// Map backend 400 errors back to field-specific errors.
			const status = response.response?.status;
			const message = extractErrorMessage(response.error, '');

			if (status === 429) {
				return fail(429, {
					errors: { form: 'throttled' },
					emailChange: { failed: true }
				});
			}

			if (status === 400) {
				const lower = message.toLowerCase();
				if (lower.includes('password')) {
					return fail(400, {
						errors: { password: 'wrongPassword' },
						emailChange: { failed: true }
					});
				}
				if (lower.includes('same')) {
					return fail(400, {
						errors: { new_email: 'sameEmail' },
						emailChange: { failed: true }
					});
				}
				if (lower.includes('already in use')) {
					return fail(400, {
						errors: { new_email: 'duplicate' },
						emailChange: { failed: true }
					});
				}
				return fail(400, {
					errors: { form: 'generic' },
					emailChange: { failed: true }
				});
			}

			return fail(500, {
				errors: { form: 'generic' },
				emailChange: { failed: true }
			});
		} catch (error) {
			log.error('email_change_request_failed', { error });
			return fail(500, {
				errors: { form: 'generic' },
				emailChange: { failed: true }
			});
		}
	}
};
