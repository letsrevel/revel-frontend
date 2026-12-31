import type { Actions, PageServerLoad } from './$types';
import { confirmGuestAnswers, type ConfirmOutcome } from '$lib/server/guest-questionnaire-links';
import { tokenPageHeaders } from '$lib/server/token-page-headers';

/**
 * The confirm link of the answers of a guest (#2118). A token page: noindex,
 * never cached, only the origin as referrer.
 *
 * `load` sends no request at all. Some mail scanners open links and run the
 * page, so only a click on the button (the form action) sends the answers.
 */
export const load: PageServerLoad = ({ url, setHeaders }) => {
	// Also covers the no-JavaScript POST, which runs `load` after the action:
	// the action must not set these headers a second time.
	tokenPageHeaders(setHeaders);
	return { token: url.searchParams.get('token') ?? '' };
};

export const actions = {
	default: async ({ url, fetch }) => {
		const token = url.searchParams.get('token') ?? '';
		const result: ConfirmOutcome = token
			? await confirmGuestAnswers(fetch, token)
			: { state: 'invalid' };
		return { result };
	}
} satisfies Actions;
