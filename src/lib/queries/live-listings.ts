import type { QueryClient } from '@tanstack/svelte-query';
import * as m from '$lib/paraglide/messages.js';
import { eventintegrationsListListings } from '$lib/api/generated/sdk.gen';
import type { EventListingSchema } from '$lib/api/generated/types.gen';
import { stopsSale, type AccessState } from '$lib/utils/sale-stop';

/** How long a close confirmation waits for the listings before it asks without them. */
export const LISTINGS_WAIT_MS = 2_000;

/** Names of the platforms that still sell the event. A stopped listing stays `live`; its report says so. */
export function livePlatforms(listings: EventListingSchema[]): string[] {
	return listings
		.filter(
			(l) =>
				l.connection_status === 'active' &&
				l.link?.remote_status === 'live' &&
				l.link.sync_state !== 'broken' &&
				!l.link.sync_report?.some((entry) => entry.code === 'sale_stopped')
		)
		.map((l) => l.display_name);
}

/**
 * For advisory warnings only: no retry, and a failure means no warning.
 * The key is under `['event-admin', id, 'listings']`, so its invalidation covers it.
 */
export function liveListingsQueryOptions(eventId: string) {
	return {
		queryKey: ['event-admin', eventId, 'listings', 'live'] as const,
		queryFn: async (): Promise<string[]> => {
			const res = await eventintegrationsListListings({ path: { event_id: eventId } });
			if (res.error || !res.data) throw new Error(m['listings.loadFailed']());
			return livePlatforms(res.data);
		},
		retry: false
	};
}

/**
 * The text of a "close this event?" question, with the sale warning when closing
 * stops a live listing. Never fails and never waits longer than `LISTINGS_WAIT_MS`.
 */
export async function closeConfirmMessage(
	queryClient: QueryClient,
	event: AccessState & { id: string },
	message: string
): Promise<string> {
	if (!stopsSale(event, { ...event, status: 'closed' })) return message;
	let timer: ReturnType<typeof setTimeout> | undefined;
	const timeout = new Promise<string[]>((resolve) => {
		timer = setTimeout(() => resolve([]), LISTINGS_WAIT_MS);
	});
	try {
		const platforms = await Promise.race([
			queryClient.fetchQuery({ ...liveListingsQueryOptions(event.id), staleTime: 0 }),
			timeout
		]);
		if (platforms.length === 0) return message;
		return `${message}\n\n${m['listings.saleStopWarning']({ platform: platforms.join(', ') })}`;
	} catch {
		return message;
	} finally {
		clearTimeout(timer);
	}
}
