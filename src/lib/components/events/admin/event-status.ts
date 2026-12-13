import * as m from '$lib/paraglide/messages.js';
import type { EventDetailSchema } from '$lib/api/generated/types.gen';
import { eventadmincoreUpdateEventStatus } from '$lib/api/generated/sdk.gen';
import { extractApiErrorDetail } from '$lib/utils/api-error-detail';
import { orgVisibilityStatusBody } from '$lib/utils/org-visibility-error';
import {
	OrgVisibilityCancelled,
	throwIfOrgVisibilityRequired,
	withOrgVisibility,
	type OrgVisibilityPrompt
} from '$lib/components/organization/org-visibility-prompt.svelte';

export type EventStatusTarget = 'draft' | 'open' | 'closed' | 'cancelled';

/**
 * Changes an event's status. When the backend answers `org_visibility_too_low`,
 * asks the organizer through `prompt` and retries once with the choice (#1470).
 *
 * Throws `OrgVisibilityCancelled` when the organizer dismisses the prompt (callers
 * stay silent, see `isSilentStatusError`), and an `Error` with the backend's detail
 * or the generic fallback for every other failure.
 */
export async function sendEventStatus(args: {
	eventId: string;
	status: EventStatusTarget;
	accessToken: string | null;
	prompt: Pick<OrgVisibilityPrompt, 'ask' | 'inform'>;
}): Promise<EventDetailSchema> {
	const { eventId, status, accessToken, prompt } = args;
	if (!accessToken) throw new Error(m['eventEditPage.error_notAuthenticated']());

	return withOrgVisibility(async (orgVisibility) => {
		const response = await eventadmincoreUpdateEventStatus({
			path: { event_id: eventId, status },
			body: orgVisibilityStatusBody(orgVisibility),
			headers: { Authorization: `Bearer ${accessToken}` }
		});

		if (response.error) {
			throwIfOrgVisibilityRequired(response.error);
			throw new Error(
				extractApiErrorDetail(response.error) ?? m['eventEditPage.error_updateStatusFailed']()
			);
		}
		if (!response.data) throw new Error(m['eventEditPage.error_updateStatusFailed']());
		return response.data;
	}, prompt);
}

/** True when a status mutation error needs no alert (the organizer dismissed the prompt). */
export function isSilentStatusError(err: unknown): boolean {
	return err instanceof OrgVisibilityCancelled;
}
