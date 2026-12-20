import { describe, expect, it } from 'vitest';
import * as m from '$lib/paraglide/messages.js';
import { describeRegisterError } from './errors';
import { RegisterApiError } from './api';

describe('describeRegisterError 404', () => {
	it('keeps the stale register-entry copy for register actions', () => {
		const d = describeRegisterError(new RegisterApiError(404, null), 'save');
		expect(d.stale).toBe(true);
	});
	it('a lookup 404 is the generic error, never stale', () => {
		const d = describeRegisterError(new RegisterApiError(404, null), 'lookup');
		expect(d.stale).toBe(false);
		const generic = describeRegisterError(new RegisterApiError(500, null), 'lookup');
		expect(d.message).toBe(generic.message);
		expect(d.message).not.toBe(
			describeRegisterError(new RegisterApiError(404, null), 'save').message
		);
	});
});

describe('describeRegisterError 403', () => {
	const permissionCopy = () => m['memberRegister.errorNeedsSubscriptionsPermission']();
	for (const action of ['end', 'unlink', 'merge', 'update'] as const) {
		it(`maps a 403 on ${action} to the manage-subscriptions copy`, () => {
			const d = describeRegisterError(new RegisterApiError(403, { detail: 'Forbidden.' }), action);
			expect(d.message).toBe(permissionCopy());
			expect(d.detail).toBeNull();
			expect(d.stale).toBe(false);
		});
	}
	// A create, a list read, an invite, an export or an owner-only delete cannot
	// hit the subscription guard: their 403 is a lost permission, not this one.
	for (const action of ['save', 'delete', 'export', 'invite', 'invite-all', 'lookup'] as const) {
		it(`keeps the generic copy for a 403 on ${action}`, () => {
			const d = describeRegisterError(new RegisterApiError(403, { detail: 'Forbidden.' }), action);
			expect(d.message).not.toBe(permissionCopy());
			expect(d.message).toBe(m['memberRegister.errorGeneric']());
		});
	}
});

describe('describeRegisterError 409', () => {
	it('shows the backend sentence as the message and is stale for non-delete actions', () => {
		const d = describeRegisterError(
			new RegisterApiError(409, { detail: 'This register entry has a live subscription.' }),
			'end'
		);
		expect(d.message).toBe('This register entry has a live subscription.');
		expect(d.detail).toBeNull();
		expect(d.stale).toBe(true);
	});

	it('shows the backend sentence for delete and is not stale', () => {
		const d = describeRegisterError(
			new RegisterApiError(409, {
				detail: 'This register entry has recorded membership payments; it cannot be deleted.'
			}),
			'delete'
		);
		expect(d.message).toBe(
			'This register entry has recorded membership payments; it cannot be deleted.'
		);
		expect(d.detail).toBeNull();
		expect(d.stale).toBe(false);
	});

	it('falls back to the stale copy for non-delete actions without a body', () => {
		const d = describeRegisterError(new RegisterApiError(409, null), 'save');
		expect(d.message).toBe(m['memberRegister.errorStale']());
		expect(d.detail).toBeNull();
		expect(d.stale).toBe(true);
	});

	it('falls back to the delete-linked copy for delete without a body', () => {
		const d = describeRegisterError(new RegisterApiError(409, null), 'delete');
		expect(d.message).toBe(m['memberRegister.errorDeleteLinked']());
		expect(d.detail).toBeNull();
		expect(d.stale).toBe(false);
	});
});
