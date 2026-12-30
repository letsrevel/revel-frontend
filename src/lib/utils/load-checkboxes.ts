import {
	eventpublicdetailsGetEvent,
	eventpublicticketsListTiers
} from '$lib/api/generated/sdk.gen';
import type { CheckboxSchema } from '$lib/api/generated/types.gen';

export interface EventCheckboxes {
	/** Boxes of the event. */
	event: CheckboxSchema[];
	/** Boxes of each tier, by tier id. */
	tiers: Record<string, CheckboxSchema[]>;
	/** `day_members_allowed` of each tier, by tier id (#1611). */
	dayMembersAllowed?: Record<string, boolean>;
}

interface LoadEventCheckboxesOptions {
	eventId: string;
	/** Token of an invitation link. */
	eventToken?: string | null;
	/** Also load the boxes of the ticket tiers. */
	withTiers: boolean;
}

/**
 * Load the checkboxes of an event again, in the browser. The page holds copies
 * of the event and its tiers, so `invalidateAll()` alone does not refresh them.
 *
 * @throws when a request fails: an empty list would read as "no boxes".
 */
export async function loadEventCheckboxes({
	eventId,
	eventToken,
	withTiers
}: LoadEventCheckboxesOptions): Promise<EventCheckboxes> {
	const request = {
		path: { event_id: eventId },
		...(eventToken ? { headers: { 'X-Event-Token': eventToken } } : {})
	};
	const [event, tiers] = await Promise.all([
		eventpublicdetailsGetEvent(request),
		withTiers ? eventpublicticketsListTiers(request) : null
	]);
	if (event.error || !event.data) {
		throw new Error('Could not load the event checkboxes', { cause: event.error });
	}
	if (tiers && (tiers.error || !tiers.data)) {
		throw new Error('Could not load the tier checkboxes', { cause: tiers.error });
	}
	// Only the flags that came: a response without them changes nothing.
	const dayMembersAllowed = Object.fromEntries(
		(tiers?.data ?? []).flatMap((tier) =>
			tier.id && tier.day_members_allowed !== undefined ? [[tier.id, tier.day_members_allowed]] : []
		)
	);
	return {
		event: event.data.checkboxes ?? [],
		tiers: Object.fromEntries(
			(tiers?.data ?? []).flatMap((tier) => (tier.id ? [[tier.id, tier.checkboxes ?? []]] : []))
		),
		...(Object.keys(dayMembersAllowed).length > 0 ? { dayMembersAllowed } : {})
	};
}

/** Writes boxes that were loaded again into the page's copies of the event and tiers. */
export function applyLoadedCheckboxes(
	event: { checkboxes?: CheckboxSchema[] },
	tiers: { id?: string | null; checkboxes?: CheckboxSchema[]; day_members_allowed?: boolean }[],
	loaded: EventCheckboxes
): void {
	event.checkboxes = loaded.event;
	for (const tier of tiers) {
		if (!tier.id) continue;
		tier.checkboxes = loaded.tiers[tier.id] ?? tier.checkboxes;
		tier.day_members_allowed = loaded.dayMembersAllowed?.[tier.id] ?? tier.day_members_allowed;
	}
}
