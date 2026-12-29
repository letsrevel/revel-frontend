import type { QueryClient } from '@tanstack/svelte-query';
import * as m from '$lib/paraglide/messages.js';
import {
	eventintegrationsListListings,
	eventpublicdetailsGetEvent,
	questionnaireListOrgQuestionnaires
} from '$lib/api/generated/sdk.gen';
import type { EventInListSchema, EventListingSchema } from '$lib/api/generated/types.gen';
import {
	hasAdmissionQuestionnaire,
	hasRequiredCheckbox,
	stopsSale,
	type AccessState
} from '$lib/utils/sale-stop';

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

type StatusEvent = Pick<
	EventInListSchema,
	'id' | 'status' | 'event_type' | 'visibility' | 'event_series'
> & { organization: { id: string } };

type AccessExtras = Pick<AccessState, 'hasAdmissionQuestionnaire' | 'hasRequiredCheckbox'>;

/**
 * What an event of a list does not carry: the questionnaires that screen it (its own or
 * those of its series), and a required checkbox.
 */
async function accessExtras(event: StatusEvent): Promise<AccessExtras> {
	const organization_id = event.organization.id;
	const queries: Array<{ event_id: string } | { event_series_id: string }> = [
		{ event_id: event.id }
	];
	if (event.event_series?.id) queries.push({ event_series_id: event.event_series.id });
	const [detail, ...replies] = await Promise.all([
		eventpublicdetailsGetEvent({ path: { event_id: event.id } }),
		...queries.map((query) =>
			questionnaireListOrgQuestionnaires({ query: { organization_id, ...query } })
		)
	]);
	return {
		hasAdmissionQuestionnaire: hasAdmissionQuestionnaire(
			replies.flatMap((reply) => reply.data?.results ?? [])
		),
		hasRequiredCheckbox: hasRequiredCheckbox(detail.data?.checkboxes)
	};
}

/** `accessExtras` for a dialog that is open. Advisory, like the listings: no retry. */
export function accessExtrasQueryOptions(event: StatusEvent | null) {
	return {
		queryKey: ['event-admin', event?.id, 'access-extras'] as const,
		queryFn: async (): Promise<AccessExtras> => (event ? accessExtras(event) : {}),
		enabled: !!event,
		staleTime: 0,
		retry: false
	};
}

/** The platforms whose sale stops when the event gets this status. */
async function stoppedPlatforms(
	queryClient: QueryClient,
	event: StatusEvent,
	status: 'open' | 'closed'
): Promise<string[]> {
	const next = { ...event, status };
	const stops = stopsSale(event, next);
	// Publishing a draft can also stop the sale through a questionnaire or a checkbox, which the event does not carry.
	if (!stops && !(status === 'open' && event.status === 'draft')) return [];
	const platforms = await queryClient.fetchQuery({
		...liveListingsQueryOptions(event.id),
		staleTime: 0
	});
	if (platforms.length === 0) return [];
	return stops || stopsSale(event, { ...next, ...(await accessExtras(event)) }) ? platforms : [];
}

/**
 * The sale warning for a "publish / close this event?" question, or '' when the new status
 * stops no live listing. Advisory: it never rejects.
 */
export async function saleStopNote(
	queryClient: QueryClient,
	event: StatusEvent,
	status: 'open' | 'closed'
): Promise<string> {
	try {
		const platforms = await stoppedPlatforms(queryClient, event, status);
		if (platforms.length === 0) return '';
		return m['listings.saleStopWarning']({ platform: platforms.join(', ') });
	} catch {
		return '';
	}
}
