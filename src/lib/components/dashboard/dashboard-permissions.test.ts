import { describe, it, expect } from 'vitest';
import type { OrganizationPermissionsSchema } from '$lib/api/generated/types.gen';
import { hasAdminPermissions, hasAnyAdminPermission } from './dashboard-permissions';

const permsFor = (staff: Record<string, boolean>): OrganizationPermissionsSchema =>
	({
		organization_permissions: { org1: { default: staff } }
	}) as unknown as OrganizationPermissionsSchema;

describe('hasAnyAdminPermission', () => {
	it('is true for manage_webhooks alone', () => {
		expect(hasAnyAdminPermission({ manage_webhooks: true })).toBe(true);
	});

	it.each([
		'edit_organization',
		'manage_members',
		'manage_subscriptions',
		'create_event',
		'manage_event'
	])('is true for %s', (key) => {
		expect(hasAnyAdminPermission({ [key]: true })).toBe(true);
	});

	it('is false when nothing relevant is set', () => {
		expect(hasAnyAdminPermission({})).toBe(false);
		expect(hasAnyAdminPermission({ manage_webhooks: false })).toBe(false);
	});
});

describe('hasAdminPermissions', () => {
	it('lets staff with only manage_webhooks into the admin area', () => {
		expect(hasAdminPermissions(permsFor({ manage_webhooks: true }), 'org1')).toBe(true);
	});

	it('denies staff with no admin permission', () => {
		expect(hasAdminPermissions(permsFor({ view_organization_details: true }), 'org1')).toBe(false);
	});
});
