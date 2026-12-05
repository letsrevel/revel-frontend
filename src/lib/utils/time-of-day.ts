import { getDateLocale } from '$lib/utils/date';

/**
 * Locale-aware label for a whole hour of the day ("9:00 AM" for en-US, "09:00"
 * for de-DE). The hour is a wall-clock hour with no date or zone, so the
 * formatter runs on a fixed UTC date. Lives next to `date.ts`, which is at its
 * length cap.
 */
export function formatHourOfDay(hour: number): string {
	return new Intl.DateTimeFormat(getDateLocale(), {
		hour: 'numeric',
		minute: '2-digit',
		timeZone: 'UTC'
	}).format(new Date(Date.UTC(2000, 0, 1, hour)));
}
