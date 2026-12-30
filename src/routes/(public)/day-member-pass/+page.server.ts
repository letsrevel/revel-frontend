import type { Actions, PageServerLoad } from './$types';
import {
	deleteDayMemberPass,
	getDayMemberPass,
	type DayMemberPass
} from '$lib/server/day-member-pass';
import { tokenPageHeaders } from '$lib/server/token-page-headers';

/**
 * Public page of a person for whom someone else bought a ticket (#1611).
 *
 * The person has no login and opens the page from an email, so this is a token
 * page: noindex, never cached, only the origin as referrer. `load` only reads.
 * The DELETE lives in a form action, so only an explicit confirm sends it, with
 * or without JavaScript.
 */
export const load: PageServerLoad = async ({ url, fetch, setHeaders }) => {
	// Also covers the no-JavaScript POST, which runs `load` after the action:
	// the action must not set these headers a second time.
	tokenPageHeaders(setHeaders);
	const token = url.searchParams.get('token') ?? '';
	const pass: DayMemberPass = token ? await getDayMemberPass(fetch, token) : { state: 'not_found' };
	return { token, pass };
};

export const actions = {
	default: async ({ url, fetch }) => {
		const token = url.searchParams.get('token') ?? '';
		return { result: token ? await deleteDayMemberPass(fetch, token) : ('not_found' as const) };
	}
} satisfies Actions;
