import { formatDistanceToNow } from 'date-fns';
import type { Locale } from 'date-fns';
import { de, enUS, es, fr, it, ptBR } from 'date-fns/locale';
import { getDateLocale } from '$lib/utils/date';

// pt is pt-BR, matching getDateLocale() in date.ts.
const DATE_FNS_LOCALES: Record<string, Locale> = { en: enUS, de, es, fr, it, pt: ptBR };

/** Resolve the date-fns locale that matches the active UI language. */
function getDateFnsLocale(): Locale {
	const language = getDateLocale().split('-')[0];
	return DATE_FNS_LOCALES[language] ?? enUS;
}

/**
 * Relative time to now in the active UI language, e.g. "3 days ago" or "vor 3 Tagen".
 */
export function formatRelativeToNow(date: Date | string): string {
	return formatDistanceToNow(typeof date === 'string' ? new Date(date) : date, {
		addSuffix: true,
		locale: getDateFnsLocale()
	});
}
