import { tierAnchorId } from '$lib/utils/internal-return-url';

/** The tier facts the questionnaire page needs to decide how the join step reads. */
export interface QuestionnaireTier {
	id: string;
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
