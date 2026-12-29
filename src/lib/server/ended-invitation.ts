import {
	eventpublicdetailsGetEvent,
	eventpublicdiscoveryGetEventTokenDetails
} from '$lib/api/generated/sdk.gen';
import { log } from '$lib/server/logger';

/**
 * The event of an invitation link that has ended (#1597). The event page answers 410
 * without the id, so ask for the link itself. Null when the id cannot be read: the
 * visitor then gets the plain error page.
 */
export async function endedInvitationEventId(
	fetch: typeof globalThis.fetch,
	tokenId: string
): Promise<string | null> {
	try {
		const { error, response } = await eventpublicdiscoveryGetEventTokenDetails({
			fetch,
			path: { token_id: tokenId }
		});
		if (response?.status !== 410) return null;
		// Only the 410 body has it; the 404 body of the same type union does not.
		const body: unknown = error;
		return typeof body === 'object' &&
			body !== null &&
			'event_id' in body &&
			typeof body.event_id === 'string'
			? body.event_id
			: null;
	} catch (err) {
		log.error('ended_invitation_lookup_failed', { error: err });
		return null;
	}
}

/**
 * Whether a guest can answer for the event of an ended link. A hidden event always takes the
 * request. An event that is visible without the link refuses it when it takes no guest RSVPs.
 * A lookup that fails counts as hidden.
 */
export async function endedInvitationTakesAnswer(
	fetch: typeof globalThis.fetch,
	eventId: string
): Promise<boolean> {
	try {
		const { data } = await eventpublicdetailsGetEvent({ fetch, path: { event_id: eventId } });
		return !data || (data.can_attend_without_login && !data.requires_ticket);
	} catch (err) {
		log.error('ended_invitation_event_lookup_failed', { error: err });
		return true;
	}
}
