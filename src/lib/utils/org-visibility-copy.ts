import * as m from '$lib/paraglide/messages.js';
import type { OrgVisibility, OrgVisibilityBelowLiveEvents } from './org-visibility-error';

/** Short, localized names of the visibility levels (the prompt dialog's labels). */
export const ORG_VISIBILITY_LABELS: Record<OrgVisibility, () => string> = {
	public: () => m['orgVisibilityPrompt.optionPublicLabel'](),
	unlisted: () => m['orgVisibilityPrompt.optionUnlistedLabel'](),
	'members-only': () => m['orgVisibilityPrompt.optionMembersOnlyLabel'](),
	'staff-only': () => m['orgVisibilityPrompt.optionStaffOnlyLabel']()
};

/**
 * Message for `org_visibility_below_live_events`: lowering the organization's
 * visibility would hide live events. Shared by the settings form and the setup strip.
 */
export function orgVisibilityBelowLiveEventsMessage(blocked: OrgVisibilityBelowLiveEvents): string {
	return m['orgSettingsVisibility.belowLiveEvents']({
		count: blocked.blockingEvents,
		minimum: ORG_VISIBILITY_LABELS[blocked.requiredMin]()
	});
}
