/**
 * HTTP calls of the buyer-without-login page (#1611). The token is the only
 * credential: no Authorization header, and neither the token nor the person
 * ever reaches a log line.
 */
import { daymemberticketsGetTickets, daymemberticketsSetPerson } from '$lib/api/generated/sdk.gen';
import {
	apiPersonErrors,
	type DayMember,
	type Person,
	type PersonErrors
} from '$lib/day-member/person';
import { toDayMember, validationErrors } from '$lib/day-member/wire';
import { log } from '$lib/server/logger';

export interface DayMemberTicket {
	ticketId: string;
	tierName: string;
	dayMember: DayMember | null;
}

export interface DayMemberTicketsView {
	eventName: string;
	eventStart: string;
	eventTimezone: string;
	organizationName: string;
	organizationSlug: string;
	tickets: DayMemberTicket[];
}

export type DayMemberTicketsResult =
	| { status: 'ok'; view: DayMemberTicketsView }
	| { status: 'not_found' }
	| { status: 'throttled' }
	| { status: 'error' };

export type SaveDayMemberResult =
	| { outcome: 'saved'; dayMember: DayMember | null }
	| { outcome: 'unchanged' }
	| { outcome: 'invalid'; errors: PersonErrors }
	/** A 409 without a known code: the ticket is not as we show it. `detail` is the API's text. */
	| { outcome: 'conflict'; detail: string }
	| { outcome: 'not_found' }
	| { outcome: 'throttled' }
	| { outcome: 'error' };

export async function fetchDayMemberTickets(
	token: string,
	fetch: typeof globalThis.fetch
): Promise<DayMemberTicketsResult> {
	let status: number | undefined;
	try {
		const res = await daymemberticketsGetTickets({ query: { token }, fetch });
		status = res.response?.status;
		if (status === 200 && res.data) {
			const wire = res.data;
			return {
				status: 'ok',
				view: {
					eventName: wire.event_name,
					eventStart: wire.event_start,
					eventTimezone: wire.event_timezone,
					organizationName: wire.organization_name,
					organizationSlug: wire.organization_slug,
					tickets: wire.tickets.map((ticket) => ({
						ticketId: ticket.ticket_id,
						tierName: ticket.tier_name,
						dayMember: toDayMember(ticket.day_member)
					}))
				}
			};
		}
		if (status === 404) return { status: 'not_found' };
		if (status === 429) return { status: 'throttled' };
	} catch {
		// The error text can hold the URL with the token: log the status only.
	}
	log.warning('day_member_tickets_unexpected', { status });
	return { status: 'error' };
}

/** `ticketId` goes into the path: the caller must check that it is a UUID. */
export async function saveDayMember(
	token: string,
	ticketId: string,
	person: Person,
	fetch: typeof globalThis.fetch
): Promise<SaveDayMemberResult> {
	let status: number | undefined;
	try {
		const res = await daymemberticketsSetPerson({
			path: { ticket_id: ticketId },
			query: { token },
			body: { full_name: person.fullName, email: person.email },
			fetch
		});
		status = res.response?.status;
		if (status === 200) {
			return { outcome: 'saved', dayMember: toDayMember(res.data?.day_member) };
		}
		const body = res.error as { code?: unknown; detail?: unknown } | undefined;
		const errors = apiPersonErrors(body?.code);
		if (errors) return { outcome: 'invalid', errors };
		if (status === 422) return { outcome: 'invalid', errors: validationErrors(res.error) };
		if (status === 409 && typeof body?.detail === 'string') {
			return { outcome: 'conflict', detail: body.detail };
		}
		if (status === 404) return { outcome: 'not_found' };
		if (status === 429) return { outcome: 'throttled' };
	} catch {
		// As above: no error text in the log.
	}
	log.warning('day_member_save_unexpected', { status });
	return { outcome: 'error' };
}
