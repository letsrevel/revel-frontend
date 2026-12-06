import { fail, type ActionFailure } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import {
	accountMe,
	ownershiptransfersAcceptTransfer,
	ownershiptransfersCancelByToken,
	ownershiptransfersPreviewOffer
} from '$lib/api/generated/sdk.gen';
import type { OwnershipTransferOfferSchema } from '$lib/api/generated/types.gen';
import { getApiFailure } from '$lib/server/api-result';
import { textField } from '$lib/server/form';
import { log } from '$lib/server/logger';
import {
	guardTransferLinkPage,
	runTokenAction,
	transferActionFailure,
	type LinkActionData
} from '$lib/server/ownership-transfer-link';
import { transferErrorMessage } from '$lib/utils/ownership-transfer';
import * as m from '$lib/paraglide/messages.js';

export type OfferPageState =
	| { state: 'missing'; signedIn: boolean }
	| { state: 'error'; signedIn: boolean; message: string }
	| {
			state: 'ready';
			signedIn: boolean;
			totpActive: boolean;
			offer: OwnershipTransferOfferSchema;
	  };

async function readTotpActive(bearer: string | undefined, fetchFn: typeof fetch): Promise<boolean> {
	if (!bearer) return false;
	try {
		const me = await accountMe({
			headers: { Authorization: `Bearer ${bearer}` },
			fetch: fetchFn
		});
		return me.data?.totp_active === true;
	} catch (err) {
		log.error('ownership_transfer_offer_me_error', { error: err });
		return false;
	}
}

export const load: PageServerLoad = async ({
	parent,
	setHeaders,
	url,
	fetch,
	locals
}): Promise<OfferPageState> => {
	await guardTransferLinkPage({ parent, setHeaders });
	const signedIn = Boolean(locals.user);
	const token = url.searchParams.get('token')?.trim() ?? '';
	if (!token) return { state: 'missing', signedIn };

	// The preview does not consume the token, so a mail scanner opening the link is safe.
	let result: Awaited<ReturnType<typeof ownershiptransfersPreviewOffer>>;
	try {
		result = await ownershiptransfersPreviewOffer({ body: { token }, fetch });
	} catch (err) {
		log.error('ownership_transfer_offer_preview_error', { error: err });
		return {
			state: 'error',
			signedIn,
			message: transferErrorMessage({ status: 0, body: undefined })
		};
	}
	const failure = getApiFailure(result);
	if (failure || !result.data) {
		return {
			state: 'error',
			signedIn,
			message: transferErrorMessage({
				status: failure?.status ?? 500,
				body: failure?.body,
				headers: result.response?.headers
			})
		};
	}
	const totpActive = signedIn ? await readTotpActive(locals.user?.accessToken, fetch) : false;
	return { state: 'ready', signedIn, totpActive, offer: result.data };
};

export const actions: Actions = {
	accept: async ({ request, fetch, locals, setHeaders }) => {
		setHeaders({ 'Referrer-Policy': 'no-referrer', 'Cache-Control': 'no-store' });
		const formData = await request.formData();
		const token = textField(formData, 'token').trim();
		if (!token) {
			return fail(400, {
				error: transferErrorMessage({ status: 400, body: { code: 'invalid_token' } })
			} satisfies LinkActionData);
		}
		// No API call without the acknowledgement.
		if (formData.get('acknowledge') === null) {
			return fail(400, {
				error: m['ownershipTransfer.error.acknowledgement_required'](),
				code: 'acknowledgement_required'
			} satisfies LinkActionData);
		}
		const accessToken = locals.user?.accessToken;
		if (!accessToken) {
			return fail(401, {
				error: m['ownershipTransfer.offer.signInRequired'](),
				signInRequired: true
			} satisfies LinkActionData);
		}
		const otp = textField(formData, 'otp').trim();
		try {
			const result = await ownershiptransfersAcceptTransfer({
				body: {
					token,
					acknowledge: true,
					disconnect_integrations: textField(formData, 'integrations') === 'disconnect',
					...(otp ? { otp } : {})
				},
				headers: { Authorization: `Bearer ${accessToken}` },
				fetch
			});
			if (getApiFailure(result) !== null) return transferActionFailure(result);
			return {
				success: true,
				done: 'accepted',
				completesAt: result.data?.completes_at ?? null
			} satisfies LinkActionData;
		} catch (err) {
			log.error('ownership_transfer_accept_error', { error: err });
			return transferActionFailure({ error: err });
		}
	},

	// Declining posts the OFFER token to the cancel endpoint. Works signed in or out.
	decline: async ({ request, fetch, setHeaders }) => {
		setHeaders({ 'Referrer-Policy': 'no-referrer', 'Cache-Control': 'no-store' });
		const outcome = await runTokenAction(
			request,
			(token) => ownershiptransfersCancelByToken({ body: { token }, fetch }),
			'ownership_transfer_decline_error'
		);
		if ('success' in outcome && outcome.success) {
			return { success: true, done: 'declined' } satisfies LinkActionData;
		}
		// Tag the refusal so the page shows it next to the decline button, signed in or out.
		const failed = outcome as ActionFailure<LinkActionData>;
		return fail(failed.status, { ...failed.data, action: 'decline' } satisfies LinkActionData);
	}
};
