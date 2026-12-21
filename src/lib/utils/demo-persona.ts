/** Browser side of the demo-persona pre-filter on the listing pages. */
import { PERSONA_CLEARED_COOKIE, PERSONA_COOKIE_MAX_AGE } from '$lib/constants/demo-personas';
import { hasTag } from '$lib/utils/tags';

/** Applies the persona tag as a default while the URL carries no `tags` param. */
export function withPersonaTag<T extends { tags?: string[] }>(
	filters: T,
	url: URL,
	persona: string | null | undefined
): T {
	return persona && !url.searchParams.has('tags') ? { ...filters, tags: [persona] } : filters;
}

/** Remembers that the visitor removed the pre-filter, so it does not come back. */
export function markPersonaCleared(): void {
	document.cookie = `${PERSONA_CLEARED_COOKIE}=1; path=/; max-age=${PERSONA_COOKIE_MAX_AGE}; samesite=lax`;
}

/**
 * Marks the pre-filter as cleared when a filter change drops the persona tag.
 * Returns true when it did, so the caller can force the loaders to run again:
 * the target URL can equal the current one.
 */
export function dismissPersonaIfRemoved(
	persona: string | null | undefined,
	current: readonly string[] | undefined,
	next: readonly string[] | undefined
): boolean {
	if (!persona || !hasTag(current ?? [], persona) || hasTag(next ?? [], persona)) return false;
	markPersonaCleared();
	return true;
}
