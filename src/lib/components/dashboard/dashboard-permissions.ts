import type {
	OrganizationPermissionsSchema,
	MembershipStatus,
	MembershipTierSchema
} from '$lib/api/generated/types.gen';
import type { Tone } from '$lib/components/common/tones';

/**
 * Permission helpers for the dashboard, derived from the auth store's
 * OrganizationPermissionsSchema. Pure functions — pass the current
 * `permissions` object in; callers own reactivity.
 */

// Check if user can organize events (is owner/staff of at least one org)
export function canOrganizeEvents(permissions: OrganizationPermissionsSchema | null): boolean {
	if (!permissions?.organization_permissions) return false;

	// Check if user is owner or has organizing permissions for any org
	return Object.values(permissions.organization_permissions).some((orgPerms) => {
		// If owner, they can organize
		if (orgPerms === 'owner') return true;

		// Check if they have event creation/management permissions
		if (typeof orgPerms === 'object' && orgPerms.default) {
			const perms = orgPerms.default;
			return !!(perms.create_event || perms.manage_event);
		}

		return false;
	});
}

/**
 * True when a staff permission set holds any permission that opens the org admin
 * area. Shared by the Admin button, the user menu and `hasAdminPermissions`, so a
 * new admin permission is added in one place.
 */
export function hasAnyAdminPermission(perms: {
	edit_organization?: boolean;
	manage_members?: boolean;
	manage_subscriptions?: boolean;
	manage_webhooks?: boolean;
	create_event?: boolean;
	manage_event?: boolean;
}): boolean {
	return !!(
		perms.edit_organization ||
		perms.manage_members ||
		perms.manage_subscriptions ||
		perms.manage_webhooks ||
		perms.create_event ||
		perms.manage_event
	);
}

// Helper to check if user has admin permissions for an organization
export function hasAdminPermissions(
	permissions: OrganizationPermissionsSchema | null,
	orgId: string
): boolean {
	if (!permissions?.organization_permissions) {
		return false;
	}

	const orgPerms = permissions.organization_permissions[orgId];

	// If user is owner, they have all permissions
	if (orgPerms === 'owner') {
		return true;
	}

	// Check if user has any admin-level permissions
	if (typeof orgPerms === 'object' && orgPerms.default) {
		return hasAnyAdminPermission(orgPerms.default);
	}

	return false;
}

const MEMBERSHIP_STATUSES: readonly MembershipStatus[] = [
	'active',
	'paused',
	'cancelled',
	'banned',
	'awaiting_payment'
];

// Helper to get membership status for an organization
export function getMembershipStatus(
	permissions: OrganizationPermissionsSchema | null,
	orgId: string
): MembershipStatus | null {
	if (!permissions?.memberships) return null;
	const membership = permissions.memberships[orgId];
	return MEMBERSHIP_STATUSES.find((status) => status === membership?.status) ?? null;
}

// Helper to get membership tier for an organization
export function getMembershipTier(
	permissions: OrganizationPermissionsSchema | null,
	orgId: string
): MembershipTierSchema | null {
	if (!permissions?.memberships) return null;
	const membership = permissions.memberships[orgId];
	return membership?.tier || null;
}

// Helper to check if user is owner
export function isOwner(permissions: OrganizationPermissionsSchema | null, orgId: string): boolean {
	if (!permissions?.organization_permissions) return false;
	return permissions.organization_permissions[orgId] === 'owner';
}

// Helper to check if user is staff (not owner)
export function isStaff(permissions: OrganizationPermissionsSchema | null, orgId: string): boolean {
	if (!permissions?.organization_permissions) return false;
	const orgPerms = permissions.organization_permissions[orgId];
	return typeof orgPerms === 'object' && orgPerms !== null;
}

// Helper to check if user owns any organization
export function ownsOrganization(permissions: OrganizationPermissionsSchema | null): boolean {
	if (!permissions?.organization_permissions) return false;
	return Object.values(permissions.organization_permissions).some((perms) => perms === 'owner');
}

// Membership status → StatusBadge tone mapping (rebrand: replaces the
// hand-picked bg-green-100/dark:bg-green-900-style pairs with the shared
// semantic tone system).
export const statusTones: Record<MembershipStatus, Tone> = {
	active: 'success',
	paused: 'warning',
	cancelled: 'neutral',
	banned: 'danger',
	awaiting_payment: 'warning'
};
