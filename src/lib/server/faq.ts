import type { FaqEntry } from '$lib/api/generated/types.gen';
import { eventseriesGetEventSeries, organizationGetOrganization } from '$lib/api';
import { log } from '$lib/server/logger';
import { ADVISORY_REQUEST_TIMEOUT_MS } from '$lib/server/advisory';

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

type SdkOptions = Pick<Parameters<typeof organizationGetOrganization>[0], 'fetch' | 'headers'>;

/**
 * Start the series and organization FAQ requests of an event page now, so they run in
 * parallel with the other loads. Both promises never reject; the caller awaits them.
 */
export function startEventParentFaqs(args: {
	fetch: SdkOptions['fetch'];
	headers: SdkOptions['headers'];
	event: { event_series?: { id: string } | null; organization: { slug: string } };
	/** Deadline for both reads. A stalled parent read gives [] when it passes. */
	timeoutMs?: number;
}): { seriesFaq: Promise<FaqEntry[]>; organizationFaq: Promise<FaqEntry[]> } {
	const { fetch, headers, event, timeoutMs = ADVISORY_REQUEST_TIMEOUT_MS } = args;
	// The FAQ of a parent scope is advisory: a stalled read must not hold the event page.
	const signal = AbortSignal.timeout(timeoutMs);
	const seriesFaq = event.event_series
		? loadScopeFaq(
				eventseriesGetEventSeries({
					fetch,
					path: { series_id: event.event_series.id },
					headers,
					signal
				}),
				'series'
			)
		: Promise.resolve([]);
	const organizationFaq = loadScopeFaq(
		organizationGetOrganization({
			fetch,
			path: { slug: event.organization.slug },
			headers,
			signal
		}),
		'organization'
	);
	return { seriesFaq, organizationFaq };
}
