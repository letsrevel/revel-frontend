import { isMissingParam } from '$lib/server/missing-slug';
import * as m from '$lib/paraglide/messages.js';
import { organizationListResources, organizationGetOrganization } from '$lib/api/generated/sdk.gen';
import { error } from '@sveltejs/kit';
import { canonicalTenantRedirect } from '$lib/server/tenant-canonical';
import type { PageServerLoad } from './$types';
import { extractErrorMessage } from '$lib/utils/errors';
import { throwIfTransientUpstream } from '$lib/server/upstream';

export const load: PageServerLoad = async ({ params, fetch, locals, url }) => {
	if (isMissingParam(params.slug)) {
		throw error(404, m['serverErrors.common.organizationNotFound']());
	}

	// Prepare headers with authentication if user is logged in
	const headers: HeadersInit = {};
	if (locals.user?.accessToken) {
		headers['Authorization'] = `Bearer ${locals.user.accessToken}`;
	}

	// Fetch organization details
	const organizationResponse = await organizationGetOrganization({
		fetch,
		path: { slug: params.slug },
		headers
	});

	if (organizationResponse.error) {
		throwIfTransientUpstream(organizationResponse.response);
		const errorMessage = extractErrorMessage(
			organizationResponse.error,
			m['serverErrors.common.organizationNotFound']()
		);
		throw error(404, errorMessage);
	}

	if (organizationResponse.data) canonicalTenantRedirect(locals, organizationResponse.data, url);

	// Fetch resources for this organization (pass auth to see restricted resources)
	const resourcesResponse = await organizationListResources({
		fetch,
		path: { slug: params.slug },
		headers
	});

	if (resourcesResponse.error) {
		throwIfTransientUpstream(resourcesResponse.response);
		const errorMessage = extractErrorMessage(
			resourcesResponse.error,
			m['serverErrors.public.loadResourcesFailed']()
		);
		throw error(500, errorMessage);
	}

	return {
		organization: organizationResponse.data,
		brandTheme: organizationResponse.data?.brand_theme ?? null,
		resources: resourcesResponse.data?.results || []
	};
};
