import * as m from '$lib/paraglide/messages.js';
import type { PageServerLoad } from './$types';
import { error, redirect } from '@sveltejs/kit';
import {
	eventpublicdetailsGetEvent,
	eventpublicdiscoveryGetEventTokenDetails
} from '$lib/api/generated/sdk.gen';
import type { EventTokenRejectionSchema } from '$lib/api/generated/types.gen';
import { extractErrorMessage } from '$lib/utils/errors';
import { throwIfTransientUpstream } from '$lib/server/upstream';
import { endedInvitationTakesAnswer } from '$lib/server/ended-invitation';
import { forgetPendingToken, PENDING_EVENT_TOKEN_COOKIE } from '$lib/server/token-claim';
import { getTurnstileSiteKey } from '$lib/server/features';
import { safeReturnUrl } from '$lib/utils/safe-redirect';

export const load: PageServerLoad = async ({ params, fetch, url, cookies }) => {
	const tokenId = params.token_id;

	// Fetch token details (no auth required)
	const response = await eventpublicdiscoveryGetEventTokenDetails({
		fetch,
		path: { token_id: tokenId }
	});

	// An EXISTING but unservable token answers 410 with a reason + display
	// fields (revel-backend#681) — render guidance instead of a dead 404.
	if (response.response?.status === 410 && response.error) {
		forgetPendingToken(cookies, PENDING_EVENT_TOKEN_COOKIE, tokenId);
		const rejection = response.error as unknown as EventTokenRejectionSchema;
		const eventId = rejection.event_id;
		return {
			token: null,
			rejection,
			answerEventId: eventId && (await endedInvitationTakesAnswer(fetch, eventId)) ? eventId : null,
			tokenId,
			canAttendWithoutLogin: false,
			turnstileSiteKey: await getTurnstileSiteKey(fetch)
		};
	}

	if (response.error || !response.data) {
		// No response (connection failure), or a 2xx whose body could not be read:
		// the token may be fine, so keep the pending invitation and ask to try again.
		if (!response.response || response.response.ok) {
			throw error(503, m['serverErrors.public.serviceUnavailable']());
		}
		throwIfTransientUpstream(response.response);
		forgetPendingToken(cookies, PENDING_EVENT_TOKEN_COOKIE, tokenId);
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

	// The token preview carries no event settings, so ask the event itself
	// whether guests may proceed without an account (backend #923: the guest
	// checkout/RSVP endpoints claim the link via X-Event-Token). The token
	// header makes a private event visible for this lookup. The client resolves
	// HTTP errors rather than throwing (`?? false` covers those); the catch is
	// only for network-level failures. Either way the lookup is non-critical —
	// no guest shortcut is offered and the sign-in path remains available.
	let canAttendWithoutLogin = false;
	try {
		const eventResponse = await eventpublicdetailsGetEvent({
			fetch,
			path: { event_id: response.data.event },
			headers: { 'X-Event-Token': tokenId }
		});
		canAttendWithoutLogin = eventResponse.data?.can_attend_without_login ?? false;
	} catch {
		// Network failure only — see above.
	}

	forgetPendingToken(cookies, PENDING_EVENT_TOKEN_COOKIE, tokenId);

	return {
		token: response.data,
		rejection: null,
		answerEventId: null,
		tokenId,
		canAttendWithoutLogin,
		turnstileSiteKey: null
	};
};
