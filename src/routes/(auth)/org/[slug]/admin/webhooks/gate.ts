import * as m from '$lib/paraglide/messages.js';
import { error } from '@sveltejs/kit';
import type { Features } from '$lib/utils/features';
import type { OrganizationPermissionsSchema } from '$lib/types/auth';
import { canManageWebhooks } from '$lib/utils/webhooks-access';

interface ParentData {
	features?: Features | null;
	isOwner: boolean;
	permissions: OrganizationPermissionsSchema | null;
	organization: { id: string };
}

/**
 * Shared gate for every Webhooks page (list, new, edit). Returns nothing: the
 * pages load their data on the client, so no API data (and no credential)
 * ever travels through SSR page data.
 *   - platform flag off -> 404 (the feature does not exist, even for the owner)
 *   - no `manage_webhooks` permission -> 403
 */
export async function requireWebhooksAccess(parent: () => Promise<ParentData>): Promise<void> {
	const { features, isOwner, permissions, organization } = await parent();

	if (features?.org_webhooks !== true) {
		throw error(404, m['serverErrors.admin.webhooksUnavailable']());
	}
	if (!canManageWebhooks({ features, isOwner, permissions, orgId: organization.id })) {
		throw error(403, m['serverErrors.admin.permissionManageWebhooks']());
	}
}
