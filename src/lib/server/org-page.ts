import { isMissingParam } from '$lib/server/missing-slug';
import * as m from '$lib/paraglide/messages.js';
import { error, isHttpError, isRedirect } from '@sveltejs/kit';
import { buildSeo } from '$lib/seo';
import { resolveLang } from '$lib/seo/server';
import {
	organizationGetOrganization,
	permissionMyPermissions,
	organizationListResources,
	organizationGetOrganizationTokenDetails,
	organizationListMembershipPlans
} from '$lib/api';
import { log } from '$lib/server/logger';
import { throwIfTransientUpstream, throwIfUnexpectedClientError } from '$lib/server/upstream';
import { canonicalTenantRedirect, serverLinkContext } from '$lib/server/tenant-canonical';
import type {
	OrganizationPermissionsSchema,
	OrganizationTokenPreviewSchema,
	MembershipTierSchema,
	MembershipStatus,
	PublicPlanSchema
} from '$lib/api/generated/types.gen';
import { canPerformAction } from '$lib/utils/permissions';

/** The request pieces the org page needs; satisfied by any RequestEvent. */
export interface OrgPageEvent {
	locals: App.Locals;
	fetch: typeof globalThis.fetch;
	url: URL;
	request: Request;
	setHeaders: (headers: Record<string, string>) => void;
}

/**
 * Server load shared by `/org/{slug}` and, on a tenant host, the root `/`
 * (#1056). On the platform host an org with an active custom domain 301s to it.
 */
export async function loadOrgPage(
	{ locals, fetch, url, request, setHeaders }: OrgPageEvent,
	slug: string
) {
	if (isMissingParam(slug)) {
		throw error(404, m['serverErrors.common.organizationNotFound']());
	}

	try {
		// Prepare headers with authentication if user is logged in
		const headers: HeadersInit = {};
		if (locals.user?.accessToken) {
			headers['Authorization'] = `Bearer ${locals.user.accessToken}`;
		}

		// Check for organization token (?ot=) for visibility
		const orgToken = url.searchParams.get('ot');
		if (orgToken) {
			headers['X-Org-Token'] = orgToken;
		}

		// Fetch organization details (pass auth and token to see private organizations)
		const orgResponse = await organizationGetOrganization({
			fetch,
			path: { slug },
			headers
		});

		if (!orgResponse.data) {
			throwIfTransientUpstream(orgResponse.response);
			if (orgResponse.response?.status === 410) {
				throw error(410, m['serverErrors.common.invitationLinkInvalid']());
			}
			throwIfUnexpectedClientError(
				'org_upstream_client_error',
				orgResponse.response,
				m['serverErrors.common.organizationLoadFailed'](),
				{ slug },
				m['serverErrors.common.organizationForbidden']()
			);
			throw error(404, m['serverErrors.common.organizationNotFound']());
		}

		const organization = orgResponse.data;

		canonicalTenantRedirect(locals, organization, url);

		// Fetch resources and the public membership plans side by side — neither
		// depends on the other, and the plans are non-fatal: an org page still
		// renders (without the membership section) if that endpoint is down.
		const [resourcesResponse, membershipPlans] = await Promise.all([
			organizationListResources({
				fetch,
				path: { slug },
				headers
			}),
			(async (): Promise<PublicPlanSchema[]> => {
				try {
					const plansResponse = await organizationListMembershipPlans({
						fetch,
						path: { slug },
						headers
					});
					return plansResponse.data ?? [];
				} catch (err) {
					log.warning('org_plans_fetch_failed', { error: err, slug });
					return [];
				}
			})()
		]);

		const resources = resourcesResponse.data?.results || [];

		// Check if user can edit this organization and if they're already a member (requires authentication)
		let canEdit = false;
		let isMember = false;
		let membershipTier: MembershipTierSchema | null = null;
		let membershipStatus: MembershipStatus | null = null;
		let isOwner = false;
		let isStaff = false;
		if (locals.user) {
			try {
				const permissionsResponse = await permissionMyPermissions({
					fetch,
					headers
				});

				if (permissionsResponse.data) {
					const userPermissions: OrganizationPermissionsSchema = permissionsResponse.data;
					// User can edit if they have 'edit_organization' permission
					canEdit = canPerformAction(userPermissions, organization.id, 'edit_organization');

					// Check if user is a member using the memberships dict
					// memberships is now a dict of { [org_id]: MinimalOrganizationMemberSchema }
					const membership = userPermissions.memberships?.[organization.id];
					if (membership) {
						isMember = true;
						// Extract tier and status from MinimalOrganizationMemberSchema
						membershipTier = membership.tier || null;
						membershipStatus = (membership.status as MembershipStatus) || null;
					}

					// Check if user is owner or staff
					const orgPermissions = userPermissions.organization_permissions?.[organization.id];
					if (orgPermissions === 'owner') {
						isOwner = true;
					} else if (orgPermissions && typeof orgPermissions === 'object') {
						// If orgPermissions is an object with permission keys, user is staff
						isStaff = true;
					}
				}
			} catch (err) {
				// If permissions fail to load, continue without them
				// User will not be able to edit by default
				log.error('org_permissions_fetch_failed', { error: err, slug });
			}
		}

		// Fetch organization token details if token parameter is present
		let organizationTokenDetails: OrganizationTokenPreviewSchema | null = null;
		if (orgToken) {
			try {
				const tokenResponse = await organizationGetOrganizationTokenDetails({
					fetch,
					path: { token_id: orgToken },
					headers
				});

				if (tokenResponse.data) {
					organizationTokenDetails = tokenResponse.data;
				}
			} catch (err) {
				// If token is invalid or expired, continue without it
				log.error('org_token_details_fetch_failed', { error: err, slug });
			}
		}

		// Only public orgs are indexable; unlisted (link-only) and restricted ones
		// must stay out of search engines even though the page may render.
		const indexable = organization.visibility === 'public';
		if (!indexable) {
			setHeaders({ 'X-Robots-Tag': 'noindex,follow' });
		}

		const lang = resolveLang(request);
		const seo = buildSeo({
			kind: 'org',
			indexable,
			url,
			lang,
			org: organization,
			tenant: locals.tenant,
			linkContext: serverLinkContext(locals)
		});

		return {
			seo,
			organization,
			brandTheme: organization.brand_theme ?? null,
			resources,
			membershipPlans,
			canEdit,
			isMember,
			membershipTier,
			membershipStatus,
			isOwner,
			isStaff,
			organizationTokenDetails, // Explicitly pass authentication state to the page
			isAuthenticated: !!locals.user
		};
	} catch (err) {
		// Re-throw SvelteKit errors/redirects (e.g. our own throw error() calls above)
		if (isHttpError(err) || isRedirect(err)) throw err;

		// Handle different error types
		if (typeof err === 'object' && err !== null && 'status' in err) {
			const status = (err as { status: number }).status;

			if (status === 404) {
				throw error(404, m['serverErrors.common.organizationNotFound']());
			}

			if (status === 403) {
				throw error(403, m['serverErrors.common.organizationForbidden']());
			}
		}

		// Generic error
		log.error('org_load_error', { error: err, slug });
		throw error(500, m['serverErrors.common.organizationLoadFailed']());
	}
}
