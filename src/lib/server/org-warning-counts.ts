/**
 * Counts for the org visibility warning (A1, #1314): how many upcoming public, unlisted or
 * invite-only events exist although the organization is hidden.
 *
 * "Upcoming" means "not started", on purpose (#1345): the events list has no
 * end-based filter, so an event that runs now is not counted.
 *
 * Imports the SDK from the `$lib/api/generated` barrel on purpose. The settings
 * route tests mock `$lib/api/generated`; the overview route tests mock
 * `$lib/api/generated/sdk.gen`, which the barrel re-exports. So one import path
 * is covered by both mocks.
 */
import { eventpublicdiscoveryListEvents } from '$lib/api/generated';
import { log } from '$lib/server/logger';
import { ADVISORY_REQUEST_TIMEOUT_MS } from '$lib/server/advisory';

export interface OrgWarningCounts {
	/** Upcoming rows with visibility public|unlisted|private and status open|closed. */
	publicEventCount: number;
	/** How many of those rows are in a series. */
	inSeriesCount: number;
	/** The response has a next page, so the counts are lower bounds. */
	partial: boolean;
}

export interface LoadOrgWarningCountsOptions {
	orgId: string;
	accessToken: string;
	fetch: typeof fetch;
}

type CountedVisibility = 'public' | 'unlisted' | 'private';
type VisibleStatus = 'open' | 'closed';

const COUNT_FILTERS: ReadonlyArray<{ visibility: CountedVisibility; status: VisibleStatus }> = [
	{ visibility: 'public', status: 'open' },
	{ visibility: 'public', status: 'closed' },
	{ visibility: 'unlisted', status: 'open' },
	{ visibility: 'unlisted', status: 'closed' },
	{ visibility: 'private', status: 'open' },
	{ visibility: 'private', status: 'closed' }
];

/**
 * One list call (upcoming only, the default). Returns `null` on any failure (fail open).
 *
 * The page has 100 rows in event order. When none of them is counted but
 * a next page exists, counted events may sit later, so six `page_size: 1` calls
 * count them (the endpoint takes one visibility and one status per call). One
 * shared deadline covers every call.
 */
export async function loadOrgWarningCounts(
	opts: LoadOrgWarningCountsOptions
): Promise<OrgWarningCounts | null> {
	const { orgId, accessToken, fetch: fetchFn } = opts;
	try {
		const headers = { Authorization: `Bearer ${accessToken}` };
		// Advisory only: a stalled request must not hold the page (fails open below).
		const signal = AbortSignal.timeout(ADVISORY_REQUEST_TIMEOUT_MS);
		const res = await eventpublicdiscoveryListEvents({
			fetch: fetchFn,
			query: { organization: orgId, page_size: 100, order_by: 'start' },
			headers,
			signal
		});
		if (res.error || !res.data) {
			log.error('org_warning_counts_failed', { error: res.error, orgId });
			return null;
		}
		const rows = res.data.results.filter(
			(e) =>
				(e.visibility === 'public' || e.visibility === 'unlisted' || e.visibility === 'private') &&
				(e.status === 'open' || e.status === 'closed')
		);
		if (rows.length === 0 && res.data.next != null) {
			const counted = await countVisibleEvents({ orgId, headers, fetchFn, signal });
			if (counted === null) return null;
			// The counts are exact, so `partial` is false. The series are unknown: the
			// count calls return no rows, so `inSeriesCount` stays 0 (no series sentence).
			return { publicEventCount: counted, inSeriesCount: 0, partial: false };
		}
		return {
			publicEventCount: rows.length,
			inSeriesCount: rows.filter((e) => e.event_series != null).length,
			partial: res.data.next != null
		};
	} catch (error: unknown) {
		log.error('org_warning_counts_failed', { error, orgId });
		return null;
	}
}

/** Sum of six exact counts, or `null` when any call fails (never a partial sum). */
async function countVisibleEvents(args: {
	orgId: string;
	headers: { Authorization: string };
	fetchFn: typeof fetch;
	signal: AbortSignal;
}): Promise<number | null> {
	const results = await Promise.all(
		COUNT_FILTERS.map((filter) =>
			eventpublicdiscoveryListEvents({
				fetch: args.fetchFn,
				query: { organization: args.orgId, ...filter, page_size: 1 },
				headers: args.headers,
				signal: args.signal
			})
		)
	);
	let total = 0;
	for (const r of results) {
		if (r.error || !r.data) {
			log.error('org_warning_counts_failed', { error: r.error, orgId: args.orgId });
			return null;
		}
		total += r.data.count;
	}
	return total;
}
