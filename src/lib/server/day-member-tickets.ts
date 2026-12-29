/**
 * HTTP calls of the buyer-without-login page (#1611). The token is the only
 * credential: no Authorization header, and neither the token nor the person
 * ever reaches a log line.
 *
 * TODO(#1611): replace with the generated functions
 */
import { client } from '$lib/api/generated/client.gen';
import {
	apiPersonErrors,
	type DayMember,
	type Person,
	type PersonErrors
} from '$lib/day-member/person';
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
	| { outcome: 'not_found' }
	| { outcome: 'throttled' }
	| { outcome: 'error' };

interface WireDayMember {
	state: string;
	full_name: string | null;
	email: string | null;
	email_status?: string | null;
	can_change: boolean;
	changes_left: number;
}

interface WireView {
	event_name: string;
	event_start: string;
	event_timezone: string;
	organization_name: string;
	organization_slug: string;
	tickets: { ticket_id: string; tier_name: string; day_member: WireDayMember | null }[];
}

function toDayMember(wire: WireDayMember | null | undefined): DayMember | null {
	if (!wire) return null;
	return {
		state: wire.state,
		fullName: wire.full_name,
		email: wire.email,
		emailStatus: wire.email_status ?? null,
		canChange: wire.can_change,
		changesLeft: wire.changes_left
	};
}

export async function fetchDayMemberTickets(
	token: string,
	fetch: typeof globalThis.fetch
): Promise<DayMemberTicketsResult> {
	let status: number | undefined;
	try {
		const res = await client.get({ url: '/api/day-member-tickets', query: { token }, fetch });
		status = res.response?.status;
		if (status === 200 && res.data) {
			const wire = res.data as WireView;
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

/** Which fields a Django Ninja 422 names. */
function validationErrors(body: unknown): PersonErrors {
	const detail = (body as { detail?: unknown } | null | undefined)?.detail;
	const errors: PersonErrors = {};
	for (const item of Array.isArray(detail) ? detail : []) {
		const loc = (item as { loc?: unknown } | null)?.loc;
		const field = Array.isArray(loc) ? loc.at(-1) : undefined;
		if (field === 'full_name') errors.fullName = 'name_invalid';
		if (field === 'email') errors.email = 'email_invalid';
	}
	return errors.fullName || errors.email ? errors : { form: 'save_failed' };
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
		const res = await client.put({
			url: '/api/day-member-tickets/{ticket_id}',
			path: { ticket_id: ticketId },
			query: { token },
			body: { full_name: person.fullName, email: person.email },
			headers: { 'Content-Type': 'application/json' },
			fetch
		});
		status = res.response?.status;
		if (status === 200) {
			const wire = res.data as { day_member?: WireDayMember | null } | undefined;
			return { outcome: 'saved', dayMember: toDayMember(wire?.day_member) };
		}
		const errors = apiPersonErrors((res.error as { code?: unknown } | undefined)?.code);
		if (errors) return { outcome: 'invalid', errors };
		if (status === 422) return { outcome: 'invalid', errors: validationErrors(res.error) };
		if (status === 404) return { outcome: 'not_found' };
		if (status === 429) return { outcome: 'throttled' };
	} catch {
		// As above: no error text in the log.
	}
	log.warning('day_member_save_unexpected', { status });
	return { outcome: 'error' };
}
