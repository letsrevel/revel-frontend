import type { Actions, PageServerLoad } from './$types';
import {
	checkPerson,
	hasPersonErrors,
	isSamePerson,
	normalizePerson,
	type Person
} from '$lib/day-member/person';
import {
	fetchDayMemberTickets,
	saveDayMember,
	type DayMemberTicketsResult,
	type SaveDayMemberResult
} from '$lib/server/day-member-tickets';
import { textField } from '$lib/server/form';
import { tokenPageHeaders } from '$lib/server/token-page-headers';

/**
 * The buyer without a login changes the persons of their tickets (#1611).
 * A token page: never cached, noindex, and `load` only reads.
 */

/** The result of one save, with what the page needs to show it at its ticket. */
export type SaveState = SaveDayMemberResult & {
	ticketId: string;
	/** As typed, so that a refused form keeps them. */
	values: Person;
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const load: PageServerLoad = async ({ url, fetch, setHeaders }) => {
	tokenPageHeaders(setHeaders);
	const token = url.searchParams.get('token') ?? '';
	const result: DayMemberTicketsResult = token
		? await fetchDayMemberTickets(token, fetch)
		: { status: 'not_found' };
	return { token, result };
};

export const actions = {
	default: async ({ url, request, fetch }): Promise<{ save: SaveState }> => {
		const token = url.searchParams.get('token') ?? '';
		const formData = await request.formData();
		const ticketId = textField(formData, 'ticket_id');
		const values: Person = {
			fullName: textField(formData, 'full_name'),
			email: textField(formData, 'email')
		};
		const state = (result: SaveDayMemberResult) => ({ save: { ...result, ticketId, values } });

		if (!token) return state({ outcome: 'not_found' });
		if (!UUID_RE.test(ticketId)) return state({ outcome: 'error' });
		const errors = checkPerson(values);
		if (hasPersonErrors(errors)) return state({ outcome: 'invalid', errors });

		// The backend ignores an unchanged person, and its answer does not say so.
		// Read the stored one: the form is not trusted to tell what is stored.
		const current = await fetchDayMemberTickets(token, fetch);
		if (current.status !== 'ok') return state({ outcome: current.status });
		const stored = current.view.tickets.find((ticket) => ticket.ticketId === ticketId)?.dayMember;
		if (stored && isSamePerson(values, stored)) return state({ outcome: 'unchanged' });

		return state(await saveDayMember(token, ticketId, normalizePerson(values), fetch));
	}
} satisfies Actions;
