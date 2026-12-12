import { isEventReturnUrl, tierAnchorId } from '$lib/utils/internal-return-url';
import { safeReturnUrl } from '$lib/utils/safe-redirect';

/** The tier facts the questionnaire page needs to decide how the join step reads. */
export interface QuestionnaireTier {
	id: string;
	/** The questionnaire that gates this tier (override or org default). */
	questionnaire_id?: string | null;
	requires_approval: boolean;
	has_plans: boolean;
}

const TIER_ANCHOR_PREFIX = tierAnchorId('');

/**
 * The tier id the applicant was looking at, read from a `#tier-<id>` anchor on
 * the return URL. It is only a HINT: the caller must check it against the
 * org's real tier list before it trusts it.
 */
export function tierIdFromReturnUrl(url: string | null | undefined): string | null {
	if (!url) return null;
	const hashAt = url.indexOf('#');
	if (hashAt === -1) return null;
	let hash = url.slice(hashAt + 1);
	try {
		hash = decodeURIComponent(hash);
	} catch {
		return null;
	}
	if (!hash.startsWith(TIER_ANCHOR_PREFIX)) return null;
	const id = hash.slice(TIER_ANCHOR_PREFIX.length);
	return id || null;
}

/**
 * The event page a return URL carries in its own `?returnUrl=` (the membership
 * page keeps the members-only event the applicant came from there), sanitized
 * like any return URL and kept only when it is an event page. Read from the
 * query string as is; the URL is never rebuilt.
 */
export function nestedEventReturnUrl(url: string | null | undefined): string | null {
	if (!url) return null;
	// The fragment first: a `?` inside `#…` is not a query.
	const hashAt = url.indexOf('#');
	const beforeHash = hashAt === -1 ? url : url.slice(0, hashAt);
	const queryAt = beforeHash.indexOf('?');
	if (queryAt === -1) return null;
	const query = beforeHash.slice(queryAt + 1);
	const nested = safeReturnUrl(new URLSearchParams(query).get('returnUrl'), '') || null;
	return isEventReturnUrl(nested) ? nested : null;
}
