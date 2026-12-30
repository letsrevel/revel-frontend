/**
 * The UI language → locale mapping behind date.ts, format.ts and friends.
 * Import it through `$lib/utils/date`, which re-exports it.
 */

import { getLocale } from '$lib/paraglide/runtime.js';

/**
 * Maps the active Paraglide UI language to a BCP 47 date locale.
 *
 * Invariant: every mapped locale renders a *textual* month for the
 * `month: 'short'` skeletons used throughout this file (guarded by a test).
 *
 * en is en-GB (#1628): day before month and a 24-hour clock. Most people who
 * use Revel in English are in Europe, and AM/PM causes mistakes. This locale
 * is for dates and times only: en-GB also writes dollars as "US$", so numbers
 * and money use getNumberLocale().
 *
 * pt deliberately maps to pt-BR, not pt-PT: pt-PT's CLDR data resolves the
 * short-month-with-day skeletons (MMMd → "d/MM", yMMMd → "dd/MM/y") to
 * *numeric* patterns — Portugal's editorial convention for medium-length
 * dates — so `formatEventDate` would render "sexta, 24/10" where every other
 * locale shows a month word. The language material is identical between the
 * two (same month/weekday names, same "de … de …" construction, same "às"
 * connector); pt-BR differs only in preferring textual medium dates
 * ("sex., 24 de out.") and three-letter weekday abbreviations ("sex." vs
 * pt-PT "sexta") — natural, fully intelligible Portuguese for either
 * audience, and consistent with the app-wide "month is always a word" intent
 * (cf. formatDateTimeReadback).
 */
const LOCALE_MAP: Record<string, string> = {
	en: 'en-GB',
	de: 'de-DE',
	it: 'it-IT',
	fr: 'fr-FR',
	es: 'es-ES',
	pt: 'pt-BR'
};

/**
 * UI languages with an explicit locale mapping, derived from LOCALE_MAP.
 * Exported so tests can iterate the supported set without hand-maintaining
 * a parallel list.
 */
export const SUPPORTED_UI_LANGUAGES: readonly string[] = Object.keys(LOCALE_MAP);

/**
 * Get the active UI language as a BCP 47 date locale (e.g. "en-GB", "de-DE",
 * "it-IT", "fr-FR"). Drives every human-facing date in the app, so switching
 * the UI language switches month names. Exported so calendar.ts shares it.
 */
export function getDateLocale(): string {
	return LOCALE_MAP[getLocale()] || 'en-GB';
}

/**
 * Locale for numbers, money and the other non-date Intl output (lists, units,
 * display names). The same as getDateLocale(), except that English stays en-US.
 */
export function getNumberLocale(): string {
	const locale = getDateLocale();
	return locale === 'en-GB' ? 'en-US' : locale;
}
