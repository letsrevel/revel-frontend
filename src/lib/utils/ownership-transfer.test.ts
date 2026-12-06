import { describe, it, expect } from 'vitest';
import * as m from '$lib/paraglide/messages.js';
import type {
	OwnershipTransferErrorCode,
	OwnershipTransferStatus
} from '$lib/api/generated/types.gen';
import {
	isOpenTransfer,
	isWaitingTransfer,
	transferErrorCode,
	transferErrorMessage,
	transferStatusView
} from './ownership-transfer';

const CODES: Record<OwnershipTransferErrorCode, string> = {
	invalid_token: m['ownershipTransfer.error.invalid_token'](),
	acknowledgement_required: m['ownershipTransfer.error.acknowledgement_required'](),
	email_mismatch: m['ownershipTransfer.error.email_mismatch'](),
	already_owner: m['ownershipTransfer.error.already_owner'](),
	password_required: m['ownershipTransfer.error.password_required'](),
	invalid_password: m['ownershipTransfer.error.invalid_password'](),
	invalid_otp: m['ownershipTransfer.error.invalid_otp'](),
	recently_changed: m['ownershipTransfer.error.recently_changed'](),
	already_open: m['ownershipTransfer.error.already_open'](),
	cannot_own: m['ownershipTransfer.error.cannot_own'](),
	banned: m['ownershipTransfer.error.banned'](),
	forbidden: m['ownershipTransfer.error.forbidden'](),
	reason_required: m['ownershipTransfer.error.generic'](),
	owner_changed: m['ownershipTransfer.error.owner_changed'](),
	recipient_gone: m['ownershipTransfer.error.recipient_gone'](),
	email_changed: m['ownershipTransfer.error.email_changed']()
};

const headers = (retryAfter?: string) =>
	new Headers(retryAfter === undefined ? {} : { 'Retry-After': retryAfter });

describe('transferErrorMessage: codes', () => {
	it.each(Object.entries(CODES))('maps %s to its own copy', (code, expected) => {
		expect(transferErrorMessage({ status: 400, body: { detail: 'server text', code } })).toBe(
			expected
		);
	});

	it('gives every code except reason_required its own sentence (none is the generic one)', () => {
		const generic = m['ownershipTransfer.error.generic']();
		const texts = Object.entries(CODES)
			.filter(([code]) => code !== 'reason_required')
			.map(([, text]) => text);
		expect(texts.every((t) => t !== generic)).toBe(true);
		expect(new Set(texts).size).toBe(texts.length);
		expect(CODES.reason_required).toBe(generic);
	});

	it('never shows the backend detail', () => {
		const text = transferErrorMessage({
			status: 400,
			body: { detail: 'LEAKED SERVER TEXT', code: 'invalid_password' }
		});
		expect(text).not.toContain('LEAKED');
	});
});

describe('transferErrorMessage: statuses without a known code', () => {
	it('403 without a code says only the owner can do this', () => {
		expect(transferErrorMessage({ status: 403, body: { detail: 'x' } })).toBe(
			m['ownershipTransfer.error.forbidden']()
		);
	});

	it('404 says there is no open transfer', () => {
		expect(transferErrorMessage({ status: 404, body: { detail: 'x' } })).toBe(
			m['ownershipTransfer.error.not_found']()
		);
	});

	it('a body with an unknown code falls back to the generic sentence', () => {
		expect(transferErrorMessage({ status: 400, body: { detail: 'x', code: 'brand_new' } })).toBe(
			m['ownershipTransfer.error.generic']()
		);
	});

	it('an unknown code on a 403 still reads as forbidden, on a 404 as not found', () => {
		expect(transferErrorMessage({ status: 403, body: { code: 'brand_new' } })).toBe(
			m['ownershipTransfer.error.forbidden']()
		);
		expect(transferErrorMessage({ status: 404, body: { code: 'brand_new' } })).toBe(
			m['ownershipTransfer.error.not_found']()
		);
	});

	it.each([undefined, null, 'text', 42])('a non-object body (%s) is generic', (body) => {
		expect(transferErrorMessage({ status: 500, body })).toBe(
			m['ownershipTransfer.error.generic']()
		);
	});

	it('status 0 (no response) is generic', () => {
		expect(transferErrorMessage({ status: 0, body: undefined })).toBe(
			m['ownershipTransfer.error.generic']()
		);
	});
});

describe('transferErrorMessage: 429', () => {
	it('totp_locked with Retry-After names the minutes', () => {
		expect(
			transferErrorMessage({
				status: 429,
				body: { code: 'totp_locked' },
				headers: headers('900')
			})
		).toBe(m['totpLock.paused']({ minutes: 15 }));
	});

	it('totp_locked without Retry-After has no time', () => {
		expect(transferErrorMessage({ status: 429, body: { code: 'totp_locked' } })).toBe(
			m['totpLock.pausedNoTime']()
		);
	});

	it('password_locked with and without Retry-After', () => {
		expect(
			transferErrorMessage({
				status: 429,
				body: { code: 'password_locked' },
				headers: headers('120')
			})
		).toBe(m['totpLock.passwordPaused']({ minutes: 2 }));
		expect(transferErrorMessage({ status: 429, body: { code: 'password_locked' } })).toBe(
			m['totpLock.passwordPausedNoTime']()
		);
	});

	it('a plain throttle names the minutes when Retry-After is usable', () => {
		expect(
			transferErrorMessage({ status: 429, body: { detail: 'x' }, headers: headers('61') })
		).toBe(m['ownershipTransfer.error.throttled']({ minutes: 2 }));
	});

	it.each([undefined, 'soon', '0'])('a plain throttle with Retry-After %s has no time', (value) => {
		expect(transferErrorMessage({ status: 429, body: undefined, headers: headers(value) })).toBe(
			m['ownershipTransfer.error.throttledNoTime']()
		);
	});

	it('a 429 is a throttle even when the body carries a transfer code', () => {
		expect(transferErrorMessage({ status: 429, body: { code: 'invalid_password' } })).toBe(
			m['ownershipTransfer.error.throttledNoTime']()
		);
	});
});

describe('transferErrorCode', () => {
	it('returns only codes the closed enum knows', () => {
		expect(transferErrorCode({ code: 'already_open' })).toBe('already_open');
		expect(transferErrorCode({ code: 'nope' })).toBeUndefined();
		expect(transferErrorCode({ code: 'toString' })).toBeUndefined();
		expect(transferErrorCode(null)).toBeUndefined();
		expect(transferErrorCode('already_open')).toBeUndefined();
	});
});

describe('transferStatusView', () => {
	const LABELS: Record<Exclude<OwnershipTransferStatus, 'accepted'>, [string, string]> = {
		pending_confirmation: [m['ownershipTransfer.status.pending_confirmation'](), 'warning'],
		offered: [m['ownershipTransfer.status.offered'](), 'info'],
		completed: [m['ownershipTransfer.status.completed'](), 'success'],
		cancelled: [m['ownershipTransfer.status.cancelled'](), 'neutral'],
		expired: [m['ownershipTransfer.status.expired'](), 'neutral'],
		failed: [m['ownershipTransfer.status.failed'](), 'danger']
	};

	it.each(Object.entries(LABELS))('%s has its label and tone', (status, [label, tone]) => {
		expect(
			transferStatusView({ status: status as OwnershipTransferStatus, completes_at: null })
		).toEqual({ label, tone });
	});

	it('accepted with a date reads accepted', () => {
		expect(
			transferStatusView({ status: 'accepted', completes_at: '2026-12-10T10:00:00Z' })
		).toEqual({
			label: m['ownershipTransfer.status.accepted'](),
			tone: 'brand'
		});
	});

	it.each([null, undefined, ''])('accepted with completes_at %j reads waiting', (completes_at) => {
		expect(transferStatusView({ status: 'accepted', completes_at })).toEqual({
			label: m['ownershipTransfer.status.waiting'](),
			tone: 'warning'
		});
	});

	it('only an accepted transfer can be waiting', () => {
		expect(isWaitingTransfer({ status: 'offered', completes_at: null })).toBe(false);
		expect(isWaitingTransfer({ status: 'accepted', completes_at: null })).toBe(true);
		expect(isWaitingTransfer({ status: 'accepted', completes_at: '2026-12-10T10:00:00Z' })).toBe(
			false
		);
	});

	it('the three open statuses are open, the rest are not', () => {
		expect(isOpenTransfer('pending_confirmation')).toBe(true);
		expect(isOpenTransfer('offered')).toBe(true);
		expect(isOpenTransfer('accepted')).toBe(true);
		for (const s of ['completed', 'cancelled', 'expired', 'failed'] as const) {
			expect(isOpenTransfer(s)).toBe(false);
		}
	});
});
