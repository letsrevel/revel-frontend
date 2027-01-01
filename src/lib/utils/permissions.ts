import type {
	OrganizationPermissionsSchema,
	PermissionsSchema,
	PermissionMap
} from '$lib/types/auth';

/**
 * Check if user is an owner of an organization
 */
export function isOwner(permissions: OrganizationPermissionsSchema | null, orgId: string): boolean {
	if (!permissions?.organization_permissions) {
		return false;
	}

	const orgPerms = permissions.organization_permissions[orgId];
	return orgPerms === 'owner';
}

/**
 * Get permissions for an organization
 * Returns null if no permissions found or user is owner (owners have all permissions)
 */
export function getOrgPermissions(
	permissions: OrganizationPermissionsSchema | null,
	orgId: string
): PermissionsSchema | null {
	if (!permissions?.organization_permissions) {
		return null;
	}

	const orgPerms = permissions.organization_permissions[orgId];

	// Owners have all permissions implicitly
	if (orgPerms === 'owner') {
		return null;
	}

	return orgPerms || null;
}

/**
 * Check if user can perform a specific action in an organization
 * Owners can perform all actions
 */
export function canPerformAction(
	permissions: OrganizationPermissionsSchema | null,
	orgId: string,
	action: keyof PermissionMap
): boolean {
	if (!permissions?.organization_permissions) {
		return false;
	}

	const orgPerms = permissions.organization_permissions[orgId];

	// Owners can do everything
	if (orgPerms === 'owner') {
		return true;
	}

	// Check if user has permission
	if (!orgPerms) {
		return false;
	}

	// Check default permissions
	const hasDefaultPermission = orgPerms.default?.[action] === true;

	return hasDefaultPermission;
}

/**
 * Check if user can perform a specific action on a specific event
 * A right that the event override names wins over the default permissions
 */
export function canPerformActionOnEvent(
	permissions: OrganizationPermissionsSchema | null,
	orgId: string,
	eventId: string,
	action: keyof PermissionMap
): boolean {
	if (!permissions?.organization_permissions) {
		return false;
	}

	const orgPerms = permissions.organization_permissions[orgId];

	// Owners can do everything
	if (orgPerms === 'owner') {
		return true;
	}

	if (!orgPerms) {
		return false;
	}

	// As in the backend (`OrganizationStaff.has_permission`): a right that the override
	// names, true or false, wins. A right that it leaves out follows the defaults.
	const override = orgPerms.event_overrides?.[eventId]?.[action];
	return (override ?? orgPerms.default?.[action]) === true;
}

/**
 * Get all permission keys where user has access
 * Useful for debugging or admin UIs
 */
export function getAllowedActions(
	permissions: OrganizationPermissionsSchema | null,
	orgId: string
): Array<keyof PermissionMap> {
	if (!permissions?.organization_permissions) {
		return [];
	}

	const orgPerms = permissions.organization_permissions[orgId];

	// Owners have all permissions
	if (orgPerms === 'owner') {
		return [
			'create_event',
			'create_event_series',
			'edit_event_series',
			'delete_event_series',
			'edit_event',
			'delete_event',
			'open_event',
			'close_event',
			'manage_event',
			'manage_tickets',
			'check_in_attendees',
			'invite_to_event',
			'edit_organization',
			'manage_members',
			'manage_potluck',
			'create_questionnaire',
			'edit_questionnaire',
			'delete_questionnaire',
			'evaluate_questionnaire',
			'send_announcements',
			'manage_subscriptions',
			'manage_webhooks'
		];
	}

	if (!orgPerms?.default) {
		return [];
	}

	// Return only the actions where permission is true
	return (Object.keys(orgPerms.default) as Array<keyof PermissionMap>).filter(
		(key) => orgPerms.default?.[key] === true
	);
}

/**
 * Check if user has any admin permissions in an organization
 * Useful for showing/hiding admin UI sections
 */
export function hasAnyAdminPermission(
	permissions: OrganizationPermissionsSchema | null,
	orgId: string
): boolean {
	return getAllowedActions(permissions, orgId).length > 0;
}

/**
 * Get a user-friendly message explaining why an action is not allowed
 */
export function getPermissionDeniedMessage(
	permissions: OrganizationPermissionsSchema | null,
	orgId: string,
	action: keyof PermissionMap
): string {
	if (!permissions?.organization_permissions) {
		return 'You are not authenticated';
	}

	const orgPerms = permissions.organization_permissions[orgId];

	if (!orgPerms) {
		return 'You do not have access to this organization';
	}

	if (orgPerms === 'owner') {
		return ''; // Shouldn't happen, owners have all permissions
	}

	// Provide action-specific messages
	const actionMessages: Partial<Record<keyof PermissionMap, string>> = {
		create_event: 'You do not have permission to create events',
		edit_event: 'You do not have permission to edit events',
		delete_event: 'You do not have permission to delete events',
		manage_members: 'You do not have permission to manage members',
		check_in_attendees: 'You do not have permission to check in attendees',
		evaluate_questionnaire: 'You do not have permission to evaluate questionnaires',
		manage_tickets: 'You do not have permission to manage tickets',
		invite_to_event: 'You do not have permission to invite users to events',
		send_announcements: 'You do not have permission to send announcements',
		manage_subscriptions: 'You do not have permission to manage subscriptions'
	};

	return actionMessages[action] || `You do not have permission to ${action}`;
}

/**
 * Compute potluck-specific permissions for a user
 *
 * @param permissions - The user's organization permissions
 * @param orgId - The ID of the organization
 * @param eventId - The ID of the event
 * @param potluckOpen - Whether potluck is open to regular attendees
 * @param hasRSVPd - Whether the user has RSVP'd "yes" to the event
 * @returns Object with permission flags for potluck operations
 */
export function getPotluckPermissions(
	permissions: OrganizationPermissionsSchema | null,
	orgId: string,
	eventId: string,
	potluckOpen: boolean,
	hasRSVPd: boolean
): {
	canCreate: boolean;
	hasManagePermission: boolean;
	canManageItems: boolean;
} {
	const hasManagePermission = canPerformActionOnEvent(permissions, orgId, eventId, 'manage_event');

	// User can create if:
	// 1. They have manage_event permission (staff/owner), OR
	// 2. They RSVP'd AND potluck is open
	const canCreate = hasManagePermission || (hasRSVPd && potluckOpen);

	// As in the backend: edit and delete of other people's items need `manage_potluck` (#1663).
	const canManageItems = canPerformActionOnEvent(permissions, orgId, eventId, 'manage_potluck');

	return {
		canCreate,
		hasManagePermission,
		canManageItems
	};
}

/**
 * Check if user can edit a specific potluck item
 *
 * @param isOwned - Whether the user owns the item (is_owned from API)
 * @param canManageItems - Whether the user has manage_potluck permission
 * @returns true if user can edit this item
 */
export function canEditPotluckItem(isOwned: boolean, canManageItems: boolean): boolean {
	return isOwned || canManageItems;
}

/**
 * Check if user can delete a specific potluck item
 *
 * @param isOwned - Whether the user owns the item (is_owned from API)
 * @param canManageItems - Whether the user has manage_potluck permission
 * @returns true if user can delete this item
 */
export function canDeletePotluckItem(isOwned: boolean, canManageItems: boolean): boolean {
	return isOwned || canManageItems;
}

/**
 * The Verein event preset creates a membership tier AND an admission
 * questionnaire, so it is offered only to users who may do both.
 */
export function canRunVereinPreset(
	permissions: OrganizationPermissionsSchema | null,
	orgId: string
): boolean {
	return (
		canPerformAction(permissions, orgId, 'manage_members') &&
		canPerformAction(permissions, orgId, 'create_questionnaire')
	);
}
