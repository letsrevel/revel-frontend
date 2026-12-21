// Kept out of date.ts, which is at its length cap. Takes the request language, not the UI locale.

/**
 * Short month and year in the page language, e.g. "Jun 2026" or "Juni 2026".
 * The month is text, never a number. `timeZone` is the event zone, so the month
 * is the one the event happens in. Returns '' for a missing or invalid date.
 */
export function formatMonthYearShort(
	iso: string | null | undefined,
	lang: string,
	timeZone?: string
): string {
	if (!iso) return '';
	const date = new Date(iso);
	if (Number.isNaN(date.getTime())) return '';
	try {
		return new Intl.DateTimeFormat(lang, { month: 'short', year: 'numeric', timeZone }).format(
			date
		);
	} catch {
		// Unknown IANA zone: fall back to UTC rather than drop the date.
		return new Intl.DateTimeFormat(lang, {
			month: 'short',
			year: 'numeric',
			timeZone: 'UTC'
		}).format(date);
	}
}
