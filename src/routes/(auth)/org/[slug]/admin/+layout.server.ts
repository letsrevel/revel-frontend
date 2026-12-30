import * as m from '$lib/paraglide/messages.js';
import { error } from '@sveltejs/kit';
import type { LayoutServerLoad } from './$types';
import { organizationadmincoreGetOrganization, permissionMyPermissions } from '$lib/api';
import { readEtag } from '$lib/components/events/admin/editor/etag';
import { log } from '$lib/server/logger';
import { throwIfTemporaryFailure } from '$lib/server/upstream';
import { ORG_ADMIN_DEPENDENCY } from '$lib/utils/org-visibility-error';

export const load: LayoutServerLoad = async ({ locals, params, fetch, cookies, depends }) => {
	// A publish that widened the organization invalidates this key (see withOrgVisibility).
	depends(ORG_ADMIN_DEPENDENCY);
	const user = locals.user;

	// Ensure user is authenticated
	if (!user) {
		throw error(401, m['serverErrors.admin.loginRequiredAccessPage']());
	}

	// Prepare headers with authentication
	const headers: HeadersInit = {
		Authorization: `Bearer ${user.accessToken}`
	};

	try {
		// Load organization with admin details (includes platform fees and Stripe info)
		const orgResponse = await organizationadmincoreGetOrganization({
			fetch,
			path: { slug: params.slug },
			headers
		});

		// The client resolves a failed request, so check before "no data" reads as 404.
		throwIfTemporaryFailure('org_admin_organization_unavailable', orgResponse, {
			slug: params.slug
		});

		if (!orgResponse.data) {
			throw error(404, m['serverErrors.common.organizationNotFound']());
		}

		const organization = orgResponse.data;

		// Load user permissions
		const permissionsResponse = await permissionMyPermissions({
			fetch,
			headers
		});

		throwIfTemporaryFailure('org_admin_permissions_unavailable', permissionsResponse, {
			slug: params.slug
		});

		const permissions = permissionsResponse.data;

		// Fail closed: without permissions there is no admin data.
		if (!permissions) {
			log.warning('org_admin_permissions_refused', {
				slug: params.slug,
				upstream_status: permissionsResponse.response?.status
			});
			throw error(403, m['serverErrors.admin.permissionManageOrganization']());
		}

		// Check if user has permissions to manage this organization
		const orgPermissions = permissions.organization_permissions?.[organization.id];

		// User can access admin if they are owner OR staff member
		const isOwner = orgPermissions === 'owner';
		const isStaff = orgPermissions && orgPermissions !== 'owner';

		if (!isOwner && !isStaff) {
			throw error(403, m['serverErrors.admin.permissionManageOrganization']());
		}

		// Extract permission flags for UI conditional rendering.
		// Each flag mirrors a backend OrganizationPermission guard.
		let canCreateEvent = false;
		let canEditEventSeries = false;
		let canEditOrganization = false;

		if (isOwner) {
			// Owners have all permissions.
			canCreateEvent = true;
			canEditEventSeries = true;
			canEditOrganization = true;
		} else if (isStaff && typeof orgPermissions === 'object') {
			canCreateEvent = orgPermissions.default?.create_event === true;
			canEditEventSeries = orgPermissions.default?.edit_event_series === true;
			canEditOrganization = orgPermissions.default?.edit_organization === true;
		}

		// Recurring-events admin endpoints accept either `create_event` OR
		// `edit_event_series` per plan Appendix F / backend
		// OrganizationPermission decorators. Dashboard surfaces (series
		// settings, template edit, recurrence edit, cancel occurrence,
		// generate now, pause/resume, bulk-cancel drifted) gate on the
		// union so a staff member with only `edit_event_series` (no
		// `create_event`) can still run every Phase 3 flow.
		const canManageRecurring = canCreateEvent || canEditEventSeries;

		return {
			organization,
			// ETag of the organization read; the FAQ editor on the settings page sends it as If-Match.
			organizationEtag: readEtag(orgResponse),
			isOwner,
			isStaff,
			canCreateEvent,
			canEditEventSeries,
			canEditOrganization,
			canManageRecurring,
			permissions,
			// Persisted by the sidebar toggle; read server-side so SSR renders the
			// right width on first paint (no layout shift).
			sidebarCollapsed: cookies.get('revel_admin_sidebar') === 'collapsed'
		};
	} catch (err) {
		// Handle API errors
		if (typeof err === 'object' && err !== null && 'status' in err) {
			const status = (err as { status: number }).status;

			if (status === 404) {
				throw error(404, m['serverErrors.common.organizationNotFound']());
			}

			if (status === 403) {
				throw error(403, m['serverErrors.common.permissionViewOrganization']());
			}
		}

		// Re-throw SvelteKit errors
		if (err && typeof err === 'object' && 'status' in err && 'body' in err) {
			throw err;
		}

		// Generic error
		log.error('org_admin_load_failed', { error: err, slug: params.slug });
		throw error(500, m['serverErrors.common.loadOrganizationFailed']());
	}
};
