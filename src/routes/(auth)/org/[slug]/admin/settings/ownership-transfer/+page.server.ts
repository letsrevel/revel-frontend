import * as m from '$lib/paraglide/messages.js';
import { error, fail, type Actions } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import {
	accountMe,
	organizationadminownershiptransferCancelTransfer,
	organizationadminownershiptransferGetTransfer,
	organizationadminownershiptransferStartTransfer
} from '$lib/api/generated/sdk.gen';
import type { PreviousOwnerRole } from '$lib/api/generated/types.gen';
import { getApiFailure } from '$lib/server/api-result';
import { textField } from '$lib/server/form';
import { log } from '$lib/server/logger';
import { transferErrorCode, transferErrorMessage } from '$lib/utils/ownership-transfer';
import { plainOrNull } from '$lib/utils/plain-data';

/** Which input an API refusal belongs under; everything else is a form-level message. */
export type TransferFormField = 'password' | 'otp' | 'recipient_email_confirm';

export interface TransferFormValues {
	recipient_email: string;
	recipient_email_confirm: string;
	previous_owner_role: string;
}

const ROLES: readonly PreviousOwnerRole[] = ['stay_staff', 'leave'];

function authHeaders(accessToken: string | undefined): { Authorization: string } {
	return { Authorization: `Bearer ${accessToken ?? ''}` };
}

/**
 * Owner-only page for the organization ownership transfer (BE #1668).
 *   - platform flag off -> 404 (the page does not exist, even for the owner)
 *   - not the owner     -> 403
 * A 404 from the transfer endpoint means "no open transfer", not "page missing".
 * Any other failure to read it is shown as a message; the page never 500s.
 */
export const load: PageServerLoad = async ({ parent, params, cookies, fetch }) => {
	const { features, isOwner } = await parent();

	if (features?.ownership_transfer !== true) {
		throw error(404, m['ownershipTransfer.error.not_found']());
	}
	if (!isOwner) {
		throw error(403, m['ownershipTransfer.owner.ownerOnly']());
	}

	const headers = authHeaders(cookies.get('access_token'));

	const [transferResult, meResult] = await Promise.all([
		organizationadminownershiptransferGetTransfer({
			path: { slug: params.slug },
			headers,
			fetch
		}),
		accountMe({ headers, fetch }).catch(() => null)
	]);

	const totpActive = meResult?.data?.totp_active === true;

	const failure = getApiFailure(transferResult);
	if (!failure) {
		return { transfer: plainOrNull(transferResult.data), loadError: null, totpActive };
	}
	if (failure.status === 404) {
		return { transfer: null, loadError: null, totpActive };
	}
	log.warning('ownership_transfer_load_failed', { status: failure.status });
	return {
		transfer: null,
		loadError: transferErrorMessage({
			status: failure.status,
			body: failure.body,
			headers: transferResult.response?.headers
		}),
		totpActive
	};
};

function fieldFor(code: ReturnType<typeof transferErrorCode>, status: number, body: unknown) {
	if (code === 'invalid_password' || (status === 429 && isCode(body, 'password_locked'))) {
		return 'password' satisfies TransferFormField;
	}
	if (code === 'invalid_otp' || (status === 429 && isCode(body, 'totp_locked'))) {
		return 'otp' satisfies TransferFormField;
	}
	if (code === 'email_mismatch') return 'recipient_email_confirm' satisfies TransferFormField;
	return undefined;
}

function isCode(body: unknown, code: string): boolean {
	return typeof body === 'object' && body !== null && (body as { code?: unknown }).code === code;
}

export const actions: Actions = {
	/**
	 * Start a transfer. The password and the 2FA code go to the API and nowhere
	 * else: they are never part of any returned data, not even on failure.
	 */
	start: async ({ request, params, cookies, fetch }) => {
		const formData = await request.formData();
		const recipientEmail = textField(formData, 'recipient_email').trim();
		const recipientEmailConfirm = textField(formData, 'recipient_email_confirm').trim();
		const role = textField(formData, 'previous_owner_role');
		const password = textField(formData, 'password');
		const otp = textField(formData, 'otp').replace(/\s+/g, '');
		const acknowledged = textField(formData, 'acknowledge') === 'true';

		const values: TransferFormValues = {
			recipient_email: recipientEmail,
			recipient_email_confirm: recipientEmailConfirm,
			previous_owner_role: role
		};

		const errors: Record<string, string> = {};
		if (!recipientEmail) {
			errors.recipient_email = m['ownershipTransfer.owner.form.errors.emailRequired']();
		}
		if (!recipientEmailConfirm) {
			errors.recipient_email_confirm =
				m['ownershipTransfer.owner.form.errors.emailConfirmRequired']();
		} else if (
			recipientEmail &&
			recipientEmail.toLowerCase() !== recipientEmailConfirm.toLowerCase()
		) {
			errors.recipient_email_confirm = m['ownershipTransfer.owner.form.errors.emailMismatch']();
		}
		if (!ROLES.includes(role as PreviousOwnerRole)) {
			errors.previous_owner_role = m['ownershipTransfer.owner.form.errors.roleRequired']();
		}
		if (!password) errors.password = m['ownershipTransfer.owner.form.errors.passwordRequired']();
		if (!acknowledged) {
			errors.acknowledge = m['ownershipTransfer.owner.form.errors.acknowledgeRequired']();
		}
		if (Object.keys(errors).length > 0) {
			return fail(400, { action: 'start' as const, errors, values });
		}

		const result = await organizationadminownershiptransferStartTransfer({
			path: { slug: params.slug },
			headers: authHeaders(cookies.get('access_token')),
			fetch,
			body: {
				recipient_email: recipientEmail,
				recipient_email_confirm: recipientEmailConfirm,
				previous_owner_role: role as PreviousOwnerRole,
				password,
				otp: otp || null,
				acknowledge: true
			}
		});

		const failure = getApiFailure(result);
		if (failure) {
			log.warning('ownership_transfer_start_failed', { status: failure.status });
			const status = failure.status === 0 ? 502 : failure.status;
			const code = transferErrorCode(failure.body);
			return fail(status, {
				action: 'start' as const,
				error: transferErrorMessage({
					status: failure.status,
					body: failure.body,
					headers: result.response?.headers
				}),
				field: fieldFor(code, failure.status, failure.body),
				values
			});
		}

		return { action: 'start' as const, started: true as const };
	},

	cancel: async ({ params, cookies, fetch }) => {
		const result = await organizationadminownershiptransferCancelTransfer({
			path: { slug: params.slug },
			headers: authHeaders(cookies.get('access_token')),
			fetch
		});

		const failure = getApiFailure(result);
		if (failure) {
			log.warning('ownership_transfer_cancel_failed', { status: failure.status });
			return fail(failure.status === 0 ? 502 : failure.status, {
				action: 'cancel' as const,
				error: transferErrorMessage({
					status: failure.status,
					body: failure.body,
					headers: result.response?.headers
				})
			});
		}

		return { action: 'cancel' as const, cancelled: true as const };
	}
};
