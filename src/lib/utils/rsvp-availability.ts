import { isEventPast } from '$lib/utils/date';

/**
 * A cancelled or finished event takes no new "yes" from anybody, also not from
 * the owner or staff (#1597). "No" and "maybe" stay possible.
 */
export function acceptsNewYes(event: { status?: string | null; end?: string | null }): boolean {
	// No end date means the event is not finished.
	return event.status !== 'cancelled' && !(event.end && isEventPast(event.end));
}
