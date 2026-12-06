import * as m from '$lib/paraglide/messages.js';
import type {
	OwnershipTransferErrorCode,
	OwnershipTransferSchema,
	OwnershipTransferStatus
} from '$lib/api/generated/types.gen';
import type { Tone } from '$lib/components/common/tones';
import {
	classifyOtpFailure,
	passwordLockedMessage,
	retryAfterToMinutes,
	totpLockedMessage
} from './totp-lock';

/**
 * Organization ownership transfer (BE #1668): shared copy and status helpers.
 *
 * Every refusal is shown with our own copy, keyed by the backend's stable `code`,
 * never by the translated `detail` (closed enum `OwnershipTransferErrorCode`).
 * Keyed as a full `Record` on purpose: a new backend code fails `make types` here.
 */
const ERROR_MESSAGES: Record<OwnershipTransferErrorCode, () => string> = {
	invalid_token: () => m['ownershipTransfer.error.invalid_token'](),
	acknowledgement_required: () => m['ownershipTransfer.error.acknowledgement_required'](),
	email_mismatch: () => m['ownershipTransfer.error.email_mismatch'](),
	already_owner: () => m['ownershipTransfer.error.already_owner'](),
	password_required: () => m['ownershipTransfer.error.password_required'](),
	invalid_password: () => m['ownershipTransfer.error.invalid_password'](),
	invalid_otp: () => m['ownershipTransfer.error.invalid_otp'](),
	recently_changed: () => m['ownershipTransfer.error.recently_changed'](),
	already_open: () => m['ownershipTransfer.error.already_open'](),
	cannot_own: () => m['ownershipTransfer.error.cannot_own'](),
	banned: () => m['ownershipTransfer.error.banned'](),
	forbidden: () => m['ownershipTransfer.error.forbidden'](),
	reason_required: () => m['ownershipTransfer.error.generic'](),
	owner_changed: () => m['ownershipTransfer.error.owner_changed'](),
	recipient_gone: () => m['ownershipTransfer.error.recipient_gone'](),
	email_changed: () => m['ownershipTransfer.error.email_changed']()
};

function isTransferErrorCode(code: unknown): code is OwnershipTransferErrorCode {
	return typeof code === 'string' && Object.prototype.hasOwnProperty.call(ERROR_MESSAGES, code);
}

/** The stable `code` of a refusal body, or `undefined` when it has none we know. */
export function transferErrorCode(body: unknown): OwnershipTransferErrorCode | undefined {
	if (typeof body !== 'object' || body === null) return undefined;
	const code = (body as { code?: unknown }).code;
	return isTransferErrorCode(code) ? code : undefined;
}

/** What a failed transfer call needs to be explained: status, parsed body, headers. */
export interface TransferFailure {
	/** HTTP status, `0` when no response arrived. */
	status: number;
	body: unknown;
	/** The response headers, for `Retry-After` on a 429. */
	headers?: Pick<Headers, 'get'> | null;
}

/**
 * One translated sentence for a failed transfer call.
 * - 400/403 with a known `code`: that code's copy.
 * - 403 without a code: the caller is not allowed (not the owner, impersonated session).
 * - 404: the transfer or link is gone (also the answer while the feature flag is off).
 * - 429: account lock (`password_locked`, `totp_locked`) or the request throttle,
 *   with the minutes from `Retry-After` when present.
 * Raw server text is never shown.
 */
export function transferErrorMessage(failure: TransferFailure): string {
	const { status, body } = failure;
	const response = { status, headers: (failure.headers ?? new Headers()) as Headers };
	if (status === 429) {
		const kind = classifyOtpFailure(response, body);
		if (kind === 'locked') return totpLockedMessage(response);
		if (kind === 'passwordLocked') return passwordLockedMessage(response);
		const minutes = retryAfterToMinutes(failure.headers?.get('Retry-After'));
		return minutes === null
			? m['ownershipTransfer.error.throttledNoTime']()
			: m['ownershipTransfer.error.throttled']({ minutes });
	}
	const code = transferErrorCode(body);
	if (code) return ERROR_MESSAGES[code]();
	if (status === 403) return m['ownershipTransfer.error.forbidden']();
	if (status === 404) return m['ownershipTransfer.error.not_found']();
	return m['ownershipTransfer.error.generic']();
}

/** The statuses in which a transfer can still be cancelled. */
export const OPEN_TRANSFER_STATUSES: readonly OwnershipTransferStatus[] = [
	'pending_confirmation',
	'offered',
	'accepted'
];

export function isOpenTransfer(status: OwnershipTransferStatus): boolean {
	return OPEN_TRANSFER_STATUSES.includes(status);
}

/**
 * An accepted transfer whose warning to the previous owner was not delivered:
 * `completes_at` is `null`, the transfer waits. Show "waiting", never a date.
 */
export function isWaitingTransfer(
	transfer: Pick<OwnershipTransferSchema, 'status' | 'completes_at'>
): boolean {
	return transfer.status === 'accepted' && !transfer.completes_at;
}

export interface TransferStatusView {
	label: string;
	tone: Tone;
}

const STATUS_VIEW: Record<OwnershipTransferStatus, () => TransferStatusView> = {
	pending_confirmation: () => ({
		label: m['ownershipTransfer.status.pending_confirmation'](),
		tone: 'warning'
	}),
	offered: () => ({ label: m['ownershipTransfer.status.offered'](), tone: 'info' }),
	accepted: () => ({ label: m['ownershipTransfer.status.accepted'](), tone: 'brand' }),
	completed: () => ({ label: m['ownershipTransfer.status.completed'](), tone: 'success' }),
	cancelled: () => ({ label: m['ownershipTransfer.status.cancelled'](), tone: 'neutral' }),
	expired: () => ({ label: m['ownershipTransfer.status.expired'](), tone: 'neutral' }),
	failed: () => ({ label: m['ownershipTransfer.status.failed'](), tone: 'danger' })
};

/** Badge label and tone for a transfer; an accepted transfer without `completes_at` reads "waiting". */
export function transferStatusView(
	transfer: Pick<OwnershipTransferSchema, 'status' | 'completes_at'>
): TransferStatusView {
	if (isWaitingTransfer(transfer)) {
		return { label: m['ownershipTransfer.status.waiting'](), tone: 'warning' };
	}
	return STATUS_VIEW[transfer.status]();
}
