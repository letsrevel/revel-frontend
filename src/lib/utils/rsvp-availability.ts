/**
 * A cancelled or finished event takes no new "yes" from anybody, also not from
 * the owner or staff (#1597). "No" and "maybe" stay possible.
 */
export function acceptsNewYes(event: { status?: string | null; end?: string | null }): boolean {
	if (event.status === 'cancelled') return false;
	// No end date means the event is not finished.
	return !event.end || new Date(event.end).getTime() >= Date.now();
}
