import type { Actions, PageServerLoad } from './$types';
import { ownershiptransfersCancelByToken } from '$lib/api/generated/sdk.gen';
import { guardTransferLinkPage, runTokenAction } from '$lib/server/ownership-transfer-link';

// The load makes no API call: a mail scanner that opens the link must not burn the token.
export const load: PageServerLoad = async ({ parent, setHeaders }) => {
	await guardTransferLinkPage({ parent, setHeaders });
	return {};
};

export const actions: Actions = {
	cancel: ({ request, fetch }) =>
		runTokenAction(
			request,
			(token) => ownershiptransfersCancelByToken({ body: { token }, fetch }),
			'ownership_transfer_cancel_error'
		)
};
