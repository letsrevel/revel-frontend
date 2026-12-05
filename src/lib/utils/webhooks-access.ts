import type { OrganizationPermissionsSchema } from '$lib/types/auth';
import type { Features } from './features';
import { canPerformAction } from './permissions';

export interface WebhooksAccessInput {
	/** Resolved `/version` flags; a missing object counts as "off" (fail-closed). */
	features: Pick<Features, 'org_webhooks'> | null | undefined;
	isOwner: boolean;
	permissions: OrganizationPermissionsSchema | null;
	orgId: string;
}

/**
 * True when the org admin Webhooks pages are usable: the platform flag is on
 * AND the user is the owner or a staff member granted `manage_webhooks`.
 * Mirrors the backend guards (`OrgWebhooksEnabled` + `OrganizationPermission("manage_webhooks")`).
 * The nav link and the page loaders share this, so they can never disagree.
 */
export function canManageWebhooks(input: WebhooksAccessInput): boolean {
	if (input.features?.org_webhooks !== true) {
		return false;
	}
	return input.isOwner || canPerformAction(input.permissions, input.orgId, 'manage_webhooks');
}
