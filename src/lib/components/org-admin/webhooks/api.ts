import {
	organizationadminwebhooksGetAttendeeNamesTerms,
	organizationadminwebhooksListEventTypes
} from '$lib/api/generated/sdk.gen';
import type { AttendeeNamesTermsSchema } from '$lib/api/generated/types.gen';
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

const bearer = (accessToken: string | null | undefined) => ({
	Authorization: `Bearer ${accessToken}`
});

/** Query options for the event-type catalog; shared by the new and edit pages. */
export function eventTypesQueryOptions(slug: string, accessToken: string | null | undefined) {
	return {
		queryKey: [...webhooksQueryKey(slug), 'event-types'] as const,
		queryFn: async (): Promise<string[]> =>
			unwrapWebhookResult(
				await organizationadminwebhooksListEventTypes({
					path: { slug },
					headers: bearer(accessToken)
				})
			),
		enabled: !!accessToken,
		retry: false
	};
}

/** Query options for the attendee-names terms; shared by the new and edit pages. */
export function attendeeNamesTermsQueryOptions(
	slug: string,
	accessToken: string | null | undefined
) {
	return {
		queryKey: [...webhooksQueryKey(slug), 'attendee-names-terms'] as const,
		queryFn: async (): Promise<AttendeeNamesTermsSchema> =>
			unwrapWebhookResult(
				await organizationadminwebhooksGetAttendeeNamesTerms({
					path: { slug },
					headers: bearer(accessToken)
				})
			),
		enabled: !!accessToken,
		retry: false
	};
}
