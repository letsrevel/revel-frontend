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
	return {
		event: event.data.checkboxes ?? [],
		tiers: Object.fromEntries(
			(tiers?.data ?? []).flatMap((tier) => (tier.id ? [[tier.id, tier.checkboxes ?? []]] : []))
		)
	};
}

/** Writes boxes that were loaded again into the page's copies of the event and tiers. */
export function applyLoadedCheckboxes(
	event: { checkboxes?: CheckboxSchema[] },
	tiers: { id?: string | null; checkboxes?: CheckboxSchema[] }[],
	loaded: EventCheckboxes
): void {
	event.checkboxes = loaded.event;
	for (const tier of tiers) {
		if (tier.id) tier.checkboxes = loaded.tiers[tier.id] ?? tier.checkboxes;
	}
}
