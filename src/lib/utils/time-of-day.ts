import { formatTimeOfDay } from '$lib/utils/date';

/**
 * Locale-aware label for a whole hour of the day ("9:00 AM" for en-US, "9:00"
 * for de-DE). The hour is a wall-clock hour with no date or zone, so it is
 * formatted as a fixed UTC instant through the shared `formatTimeOfDay`.
 */
export function formatHourOfDay(hour: number): string {
	return formatTimeOfDay(new Date(Date.UTC(2000, 0, 1, hour)).toISOString(), 'UTC');
}
