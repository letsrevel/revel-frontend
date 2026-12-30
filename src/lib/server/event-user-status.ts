import { eventpublicattendanceGetMyEventStatus } from '$lib/api';
import type { UserEventStatus } from '$lib/utils/eligibility';
import { isTemporaryFailure } from '$lib/utils/temporary-failure';
import { log } from './logger';

export interface EventUserStatusResult {
	userStatus: UserEventStatus | null;
	/** The status could not be loaded: unknown, which is not the same as none. */
	userStatusFailed: boolean;
}

/**
 * The signed-in person's status for an event, for the event page loaders. Never
 * throws: the page renders without it. A temporary failure sets
 * `userStatusFailed`; a refusal is just "no status".
 */
export async function loadEventUserStatus(options: {
	fetch: typeof fetch;
	headers: HeadersInit;
	eventId: string;
}): Promise<EventUserStatusResult> {
	const { fetch, headers, eventId } = options;
	try {
		const result = await eventpublicattendanceGetMyEventStatus({
			fetch,
			path: { event_id: eventId },
			headers
		});
		const upstream_status = result.response?.status;

		if (isTemporaryFailure(result)) {
			log.error('user_event_status_fetch_failed', { eventId, upstream_status });
			return { userStatus: null, userStatusFailed: true };
		}
		if (!result.data) {
			log.warning('user_event_status_fetch_failed', { eventId, upstream_status });
			return { userStatus: null, userStatusFailed: false };
		}
		// Backend returns EventRsvpSchema/EventTicketSchema with correct status types at runtime
		// but generated types are incorrect, so we need to cast
		return {
			userStatus: result.data as unknown as UserEventStatus,
			userStatusFailed: false
		};
	} catch (err) {
		// Only the error's name: its message can quote the request or the answer.
		log.error('user_event_status_fetch_failed', {
			eventId,
			errorName: err instanceof Error ? err.name : typeof err
		});
		return { userStatus: null, userStatusFailed: true };
	}
}
