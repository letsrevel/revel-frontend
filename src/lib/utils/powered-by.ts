import type { OrganizationPermissionsSchema } from '$lib/api/generated/types.gen';

/**
 * Whether an event or series page shows the "Powered by Revel" line.
 *
 * Hidden on custom domains (they have their own footer line) and for people who
 * already organize on Revel (owner or staff of any organization). A signed-in
 * visitor whose permissions did not load is treated as an organizer.
 */
export function showPoweredBy(viewer: {
	onTenantDomain: boolean;
	isSignedIn: boolean;
	permissions: OrganizationPermissionsSchema | null;
}): boolean {
	if (viewer.onTenantDomain) return false;
	if (!viewer.isSignedIn) return true;
	if (!viewer.permissions) return false;
	return Object.keys(viewer.permissions.organization_permissions ?? {}).length === 0;
}
