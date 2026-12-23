import { error, fail, type ActionFailure } from '@sveltejs/kit';
import { getApiFailure, type ApiResultLike } from '$lib/server/api-result';
import { textField } from '$lib/server/form';
import { transferErrorMessage } from '$lib/utils/ownership-transfer';
import { log } from '$lib/server/logger';
import { tokenPageHeaders } from '$lib/server/token-page-headers';
import type { Features } from '$lib/utils/features';

/** The data a link action hands back to the page. Never holds a token or a code. */
export interface LinkActionData {
	success?: boolean;
	error?: string;
	code?: string;
	signInRequired?: boolean;
	completesAt?: string | null;
	done?: 'accepted' | 'declined';
	/** Which form action produced a failure, when the page has more than one. */
	action?: 'accept' | 'decline';
}

/**
 * Shared guard of every ownership transfer link page: the platform flag off is a
 * 404, the page is never cached, and its URL (with the token) is never sent in
 * a Referer header.
 */
export async function guardTransferLinkPage(event: {
	parent: () => Promise<{ features?: Features | null }>;
	setHeaders: (headers: Record<string, string>) => void;
}): Promise<void> {
	const { features } = await event.parent();
	if (features?.ownership_transfer !== true) throw error(404);
	tokenPageHeaders(event.setHeaders);
}

type TransferResult = ApiResultLike & {
	response?: { ok: boolean; status: number; headers: Headers };
};

/** Turn a failed transfer call into the failure data of a form action. */
export function transferActionFailure(result: TransferResult): ActionFailure<LinkActionData> {
	const failure = getApiFailure(result);
	const status = failure?.status ?? 500;
	const body = failure?.body;
	const code =
		typeof body === 'object' &&
		body !== null &&
		typeof (body as { code?: unknown }).code === 'string'
			? (body as { code: string }).code
			: undefined;
	return fail(status === 0 ? 500 : status, {
		error: transferErrorMessage({ status, body, headers: result.response?.headers }),
		code,
		signInRequired: status === 401
	});
}

/**
 * Run one anonymous token action (confirm or cancel). The token comes from the
 * form body, is passed to the API and is never logged or returned.
 */
export async function runTokenAction(
	request: Request,
	call: (token: string) => Promise<TransferResult>,
	logName: string
): Promise<LinkActionData | ActionFailure<LinkActionData>> {
	const token = textField(await request.formData(), 'token').trim();
	if (!token) {
		return fail(400, {
			error: transferErrorMessage({ status: 400, body: { code: 'invalid_token' } })
		});
	}
	try {
		const result = await call(token);
		if (getApiFailure(result) === null) return { success: true };
		return transferActionFailure(result);
	} catch (err) {
		log.error(logName, { error: err });
		return transferActionFailure({ error: err });
	}
}
