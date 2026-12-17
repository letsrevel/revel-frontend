import * as m from '$lib/paraglide/messages.js';
import type { PageServerLoad } from './$types';
import { error, redirect } from '@sveltejs/kit';
import { organizationGetOrganizationTokenDetails } from '$lib/api/generated/sdk.gen';
import type { OrganizationTokenRejectionSchema } from '$lib/api/generated/types.gen';
import { extractErrorMessage } from '$lib/utils/errors';
import { throwIfTransientUpstream } from '$lib/server/upstream';
import { safeReturnUrl } from '$lib/utils/safe-redirect';

export const load: PageServerLoad = async ({ params, fetch, url }) => {
	const tokenId = params.token_id;

	// Fetch token details (no auth required)
	const response = await organizationGetOrganizationTokenDetails({
		fetch,
		path: { token_id: tokenId }
	});

	// An EXISTING but unservable token answers 410 with a reason + display
	// fields (revel-backend#681) — render guidance instead of a dead 404.
	if (response.response?.status === 410 && response.error) {
		return {
			token: null,
			rejection: response.error as unknown as OrganizationTokenRejectionSchema,
			tokenId
		};
	}

	if (response.error || !response.data) {
		throwIfTransientUpstream(response.response);
		// A stale invitation must not cost a user who just signed in the page they
		// came from: go there instead of showing a 404.
		const returnUrl = safeReturnUrl(url.searchParams.get('returnUrl'), '');
		if (returnUrl) throw redirect(303, returnUrl);
		const errorMessage = extractErrorMessage(
			response.error,
			m['serverErrors.public.tokenNotFoundOrExpired']()
		);
		throw error(404, errorMessage);
	}

	return {
		token: response.data,
		rejection: null,
		tokenId
	};
};
