import type { Actions, PageServerLoad } from './$types';
import {
	deleteGuestAnswers,
	getGuestAnswers,
	type GuestAnswers
} from '$lib/server/guest-questionnaire-links';
import { tokenPageHeaders } from '$lib/server/token-page-headers';

/**
 * The delete link of the answers of a guest (#2118). A token page: noindex,
 * never cached, only the origin as referrer. `load` only reads. The DELETE
 * lives in a form action, so only an explicit confirm sends it, with or
 * without JavaScript.
 */
export const load: PageServerLoad = async ({ url, fetch, setHeaders }) => {
	// Also covers the no-JavaScript POST, which runs `load` after the action:
	// the action must not set these headers a second time.
	tokenPageHeaders(setHeaders);
	const token = url.searchParams.get('token') ?? '';
	const answers: GuestAnswers = token
		? await getGuestAnswers(fetch, token)
		: { state: 'not_found' };
	return { token, answers };
};

export const actions = {
	default: async ({ url, fetch }) => {
		const token = url.searchParams.get('token') ?? '';
		return { result: token ? await deleteGuestAnswers(fetch, token) : ('not_found' as const) };
	}
} satisfies Actions;
