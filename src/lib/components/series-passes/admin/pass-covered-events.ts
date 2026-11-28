import type { SeriesPassAdminSchema } from '$lib/api/generated/types.gen';
import type { PassCoveredEvent } from '$lib/utils/admin-warnings/series-pass';

/** Map the saved links of a pass to the input of the pass warning rules. */
export function coveredEventsFromLinks(
	links: SeriesPassAdminSchema['tier_links']
): PassCoveredEvent[] {
	return links.map((l) => ({
		start: l.event_start,
		status: l.event_status,
		event_id: l.event_id,
		visibility: l.event_visibility,
		event_type: l.event_type,
		tier_purchasable_by: l.tier_purchasable_by
	}));
}
