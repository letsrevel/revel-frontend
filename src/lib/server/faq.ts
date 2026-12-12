import type { FaqEntry } from '$lib/api/generated/types.gen';
import { log } from '$lib/server/logger';

interface ScopeResult {
	data?: { faq?: FaqEntry[] | null } | null;
	response?: { status: number } | null;
}

/**
 * Resolve the FAQ of a parent scope (series or organization) for the event page.
 * Never rejects. A non-2xx answer (403/404 for a private scope) gives [] silently.
 * A network failure or a throw gives [] and one warning line.
 */
export async function loadScopeFaq(
	promise: PromiseLike<ScopeResult>,
	scope: string
): Promise<FaqEntry[]> {
	try {
		const result = await promise;
		if (!result.response) {
			// hey-api returns (does not throw) a network failure: no response object.
			log.warning('scope_faq_fetch_failed', { scope });
			return [];
		}
		return result.data?.faq ?? [];
	} catch (err) {
		log.warning('scope_faq_fetch_failed', { scope, error: err });
		return [];
	}
}
