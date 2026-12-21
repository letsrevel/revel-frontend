/** Browser side of the demo-persona pre-filter on the listing pages. */
import { PERSONA_CLEARED_COOKIE, PERSONA_COOKIE_MAX_AGE } from '$lib/constants/demo-personas';
import { hasTag } from '$lib/utils/tags';

/**
 * Whether a URL leaves room for the default: it names no tags, and it is not one
 * organization's list (the org page's links would otherwise hide its events).
 */
export function allowsPersonaDefault(url: URL): boolean {
	return !url.searchParams.has('tags') && !url.searchParams.has('organization');
}

/** Applies the persona tag as a default where the URL allows it. */
export function withPersonaTag<T extends { tags?: string[] }>(
	filters: T,
	url: URL,
	persona: string | null | undefined
): T {
	return persona && allowsPersonaDefault(url) ? { ...filters, tags: [persona] } : filters;
}

/**
 * Remembers that the visitor removed this persona's pre-filter, so it does not come back.
 * The persona is the value: a tab that still shows an older one cannot dismiss a newer one.
 */
export function markPersonaCleared(persona: string): void {
	document.cookie = `${PERSONA_CLEARED_COOKIE}=${persona}; path=/; max-age=${PERSONA_COOKIE_MAX_AGE}; samesite=lax`;
}

/**
 * Marks the pre-filter as cleared when a filter change drops the persona tag, or
 * removes the last tag (the default would take its place, except on one
 * organization's list). Returns true when it did, so the caller can force the
 * loaders to run again: the target URL can equal the current one.
 */
export function dismissPersonaIfRemoved(
	persona: string | null | undefined,
	current: readonly string[] | undefined,
	next: readonly string[] | undefined,
	orgScoped = false
): boolean {
	if (!persona || !current?.length || hasTag(next ?? [], persona)) return false;
	if (!hasTag(current, persona) && (next?.length || orgScoped)) return false;
	markPersonaCleared(persona);
	return true;
}
