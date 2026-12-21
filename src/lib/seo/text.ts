import { formatMonthYearShort } from '$lib/utils/month-year';
import { markdownToPlainText } from '$lib/utils/plain-text';

/**
 * Text processing utilities for SEO — stripping markup for plain-text descriptions.
 */

/** Truncate a string to `max` characters, ellipsizing when it overflows. */
export function truncate(s: string, max: number): string {
	if (!s) return '';
	if (s.length <= max) return s;
	return cutWhole(s, max - 3) + '...';
}

/** The longest start of `s`, at most `max` long, that does not break an emoji. */
function cutWhole(s: string, max: number): string {
	// Older browsers (Firefox before 125) have no Segmenter: keep surrogate pairs whole.
	if (typeof Intl.Segmenter !== 'function') {
		return s.slice(0, max).replace(/[\uD800-\uDBFF]$/, '');
	}
	let out = '';
	for (const { segment } of new Intl.Segmenter().segment(s)) {
		if (out.length + segment.length > max) break;
		out += segment;
	}
	return out;
}

/**
 * Plain text for a Markdown (and possibly HTML) description, for meta tags and
 * structured data. Delegates to `markdownToPlainText`, the single owner of
 * Markdown-to-plain-text conversion.
 */
export function stripMarkup(s: string | null | undefined): string {
	return markdownToPlainText(s);
}

/** Soft cap for a page `<title>`; only the name is shortened to stay under it. */
const TITLE_MAX = 65;
/** The name never shrinks below this, even when city, date and site are long. */
const NAME_MIN = 15;

/**
 * `{Name} · {Mon YYYY} · {City} | {Site}`. Empty parts are dropped with their
 * separator. Only the name is truncated, so the city and date always survive.
 */
export function placeTitle(
	name: string,
	parts: { date?: string; city?: string | null; site: string }
): string {
	const extras = [parts.date, parts.city?.trim()].filter((p): p is string => !!p);
	const suffix = `${extras.map((e) => ` · ${e}`).join('')} | ${parts.site}`;
	const budget = Math.max(NAME_MIN, TITLE_MAX - suffix.length);
	return `${truncate(name, budget)}${suffix}`;
}

/** Join the non-empty segments with ` · `. */
export function joinSegments(...segments: Array<string | null | undefined>): string {
	return segments.filter(Boolean).join(' · ');
}

/**
 * Event page `<title>` and meta description. The title carries month, year and
 * city. The description is the event text, else the fallback plus date and city.
 */
export function eventTitleAndDescription(
	event: {
		name: string;
		start?: string | null;
		timezone?: string | null;
		city?: { name: string } | null;
		venue?: { city?: { name: string } | null } | null;
	},
	opts: { lang: string; site: string; description: string; fallback: string }
): { title: string; description: string } {
	const date = formatMonthYearShort(event.start, opts.lang, event.timezone ?? undefined);
	// Same precedence as the event page: the venue's city wins.
	const city = (event.venue?.city ?? event.city)?.name;
	return {
		title: placeTitle(event.name, { date, city, site: opts.site }),
		description: opts.description || joinSegments(opts.fallback, date, city)
	};
}
