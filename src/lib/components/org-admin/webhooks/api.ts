import { WebhookApiError } from '$lib/utils/webhooks';

interface SdkResult<T> {
	data?: T;
	error?: unknown;
	response?: { status?: number };
}

/**
 * Unwrap a generated-SDK result. A failure throws a {@link WebhookApiError}
 * that keeps the status and the (credential-free) response body, so
 * `mapWebhookError` can classify it. Never logs the request.
 */
export function unwrapWebhookResult<T>(result: SdkResult<T>): T {
	if (result.error !== undefined && result.error !== null) {
		throw new WebhookApiError(result.response?.status, result.error);
	}
	if (result.data === undefined) {
		throw new WebhookApiError(result.response?.status, null);
	}
	return result.data;
}

export const webhooksQueryKey = (slug: string) => ['organization', slug, 'webhooks'] as const;
