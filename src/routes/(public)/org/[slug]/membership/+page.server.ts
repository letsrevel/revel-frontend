import { isMissingParam } from '$lib/server/missing-slug';
import * as m from '$lib/paraglide/messages.js';
import { error, isHttpError, isRedirect } from '@sveltejs/kit';
import { canonicalTenantRedirect, serverLinkContext } from '$lib/server/tenant-canonical';
import { buildSeo, withSiteName } from '$lib/seo';
import { resolveLang } from '$lib/seo/server';
import {
	organizationGetOrganization,
	organizationListMembershipTiers,
	permissionMyPermissions
} from '$lib/api';
import { log } from '$lib/server/logger';
import { throwIfTransientUpstream } from '$lib/server/upstream';
import type { PageServerLoad } from './$types';
import type {
	MembershipStatus,
	MembershipTierSchema,
	OrganizationPermissionsSchema,
	PublicMembershipTierSchema
} from '$lib/api/generated/types.gen';

/**
 * SSR is on (the SvelteKit default, restated because it is a decision here):
 * "become a member of X" is an indexable, linkable page, and the tier grid is
 * its entire content — rendering it only on the client would leave crawlers and
 * shared links with an empty box.
 */
export const ssr = true;

export const load: PageServerLoad = async ({ params, locals, fetch, url, request, setHeaders }) => {
	const { slug } = params;

	if (isMissingParam(slug)) {
		throw error(404, m['serverErrors.common.organizationNotFound']());
	}

	try {
		const headers: HeadersInit = {};
		if (locals.user?.accessToken) {
			headers['Authorization'] = `Bearer ${locals.user.accessToken}`;
		}
		// Same private-org escape hatch the org landing page honours, so a token
		// link that reaches the profile also reaches its membership offer.
		const orgToken = url.searchParams.get('ot');
		if (orgToken) {
			headers['X-Org-Token'] = orgToken;
		}

		const orgResponse = await organizationGetOrganization({ fetch, path: { slug }, headers });

		if (!orgResponse.data) {
			throwIfTransientUpstream(orgResponse.response);
			if (orgResponse.response?.status === 410) {
				throw error(410, m['serverErrors.common.invitationLinkInvalid']());
			}
			throw error(404, m['serverErrors.common.organizationNotFound']());
		}

		const organization = orgResponse.data;

		canonicalTenantRedirect(locals, organization, url);

		// Non-fatal: an org with no reachable tier listing still gets a page that
		// says so, rather than a 500 on a public URL people may have shared.
		const tiers = await (async (): Promise<PublicMembershipTierSchema[]> => {
			try {
				const response = await organizationListMembershipTiers({ fetch, path: { slug }, headers });
				return response.data ?? [];
			} catch (err) {
				log.warning('org_membership_tiers_fetch_failed', { error: err, slug });
				return [];
			}
		})();

		// The viewer's standing. It decides whether the page shows a badge instead
		// of N join CTAs, so it is worth the extra round trip — but never worth a
		// failed page: a permissions outage degrades to "logged in, no standing".
		let isMember = false;
		let membershipTier: MembershipTierSchema | null = null;
		let membershipStatus: MembershipStatus | null = null;
		let isOwner = false;
		let isStaff = false;
		if (locals.user) {
			try {
				const permissionsResponse = await permissionMyPermissions({ fetch, headers });
				if (permissionsResponse.data) {
					const userPermissions: OrganizationPermissionsSchema = permissionsResponse.data;
					const membership = userPermissions.memberships?.[organization.id];
					if (membership) {
						isMember = true;
						membershipTier = membership.tier || null;
						membershipStatus = (membership.status as MembershipStatus) || null;
					}

					const orgPermissions = userPermissions.organization_permissions?.[organization.id];
					if (orgPermissions === 'owner') {
						isOwner = true;
					} else if (orgPermissions && typeof orgPermissions === 'object') {
						isStaff = true;
					}
				}
			} catch (err) {
				log.error('org_membership_permissions_fetch_failed', { error: err, slug });
			}
		}

		// Same rule as the org page: only a public org is indexable.
		const indexable = organization.visibility === 'public';
		if (!indexable) setHeaders({ 'X-Robots-Tag': 'noindex,follow' });

		const lang = resolveLang(request);
		// Canonical without the query string: `?ot=` and the Stripe return flags
		// are per-visit, and each would otherwise mint a distinct canonical URL
		// for the same page.
		const canonicalUrl = new URL(url.pathname, url.origin);
		const orgSeo = buildSeo({
			kind: 'org',
			url: canonicalUrl,
			lang,
			org: organization,
			indexable,
			tenant: locals.tenant,
			linkContext: serverLinkContext(locals)
		});
		// The org SEO carries the right image, locale alternates and JSON-LD; only
		// the wording has to say what THIS page is. Overridden here rather than by
		// adding a `kind` to `buildSeo`, so the membership route owns its own copy.
		const title = locals.tenant
			? withSiteName(m['tenantChrome.membership'](), locals.tenant)
			: m['orgMembershipSeo.title']({ orgName: organization.name });
		const ogTitle = `${m['tenantChrome.membership']()} | ${organization.name}`;
		const description = locals.tenant
			? m['orgMembershipSeo.descriptionTenant']({ orgName: organization.name })
			: m['orgMembershipSeo.descriptionPlatform']({ orgName: organization.name });
		const seo = {
			...orgSeo,
			title,
			description,
			og: { ...orgSeo.og, title: ogTitle, description },
			twitter: { ...orgSeo.twitter, title: ogTitle, description }
		};

		return {
			seo,
			organization,
			brandTheme: organization.brand_theme ?? null,
			tiers,
			isMember,
			membershipTier,
			membershipStatus,
			isOwner,
			isStaff,
			isAuthenticated: !!locals.user
		};
	} catch (err) {
		if (isHttpError(err) || isRedirect(err)) throw err;

		if (typeof err === 'object' && err !== null && 'status' in err) {
			const status = (err as { status: number }).status;
			if (status === 404) throw error(404, m['serverErrors.common.organizationNotFound']());
			if (status === 403) throw error(403, m['serverErrors.common.permissionViewOrganization']());
		}

		log.error('org_membership_load_error', { error: err, slug });
		throw error(500, m['serverErrors.public.loadMembershipOptionsFailed']());
	}
};
