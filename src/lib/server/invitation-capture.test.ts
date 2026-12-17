import { describe, it, expect } from 'vitest';
import { isInvitationCapturePath } from './invitation-capture';

describe('isInvitationCapturePath', () => {
	it.each([
		['/org/acme', false],
		['/org/acme/', false],
		['/events/a/b', false],
		['/join/org/x', false],
		['/join/event/x', false],
		['/', true]
	])('accepts %s', (path, isTenantOnly) => {
		expect(isInvitationCapturePath(path, true)).toBe(true);
		expect(isInvitationCapturePath(path, false)).toBe(!isTenantOnly);
	});

	it.each([
		'/login',
		'/dashboard',
		'/orgs',
		'/organizations',
		'/eventsx',
		'/org',
		'/events',
		'/joinx/a'
	])('rejects %s', (path) => {
		expect(isInvitationCapturePath(path, true)).toBe(false);
		expect(isInvitationCapturePath(path, false)).toBe(false);
	});
});
