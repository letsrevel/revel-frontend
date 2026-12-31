/**
 * HTTP calls of the two email link pages of guest questionnaires (BE #2118):
 * confirm the answers, and read or delete them.
 *
 * The token never goes into a log line. A thrown error is logged by its class
 * name only, because its message can carry the request URL. No Authorization
 * header: the person has no login.
 */
import {
	guestquestionnairelinkConfirmGuestQuestionnaires,
	guestquestionnairelinkDeleteGuestAnswers,
	guestquestionnairelinkGetGuestAnswers
} from '$lib/api/generated/sdk.gen';
import type {
	GuestAnswersPageSchema,
	GuestQuestionnaireConfirmedSchema,
	GuestQuestionnaireErrorCode,
	GuestQuestionnaireErrorSchema
} from '$lib/api/generated/types.gen';
import { log } from '$lib/server/logger';
import { isGuestActionError, isGuestQuestionnaireError } from '$lib/utils/api-error-detail';

export interface EventTarget {
	organizationSlug: string;
	eventSlug: string;
	/** The invitation link of the guest: without it, a private event is a 404. Secret. */
	eventToken: string | null;
}

interface RefusalContext {
	eventName: string | null;
	/** `null` unless the refusal names both slugs. */
	event: EventTarget | null;
}

export type ConfirmOutcome =
	| ({
			state: 'confirmed';
			eventName: string;
			requiresTicket: boolean;
			needsReview: boolean;
	  } & EventTarget)
	| ({ state: 'expired' | 'closed' | 'deadline' } & RefusalContext)
	| ({ state: 'refused'; questionnaireName: string | null; detail: string } & RefusalContext)
	| { state: 'account_exists'; detail: string }
	| { state: 'invalid' | 'throttled' | 'error' };

export type GuestAnswers =
	| {
			state: 'pending' | 'submitted';
			eventName: string;
			organizationName: string;
			/** Names only. */
			questionnaires: string[];
			endsApprovalEverywhere: boolean;
			keepsVerdict: boolean;
	  }
	| { state: 'deleted' | 'not_found' | 'throttled' | 'error' };

export type DeleteAnswersOutcome = 'deleted' | 'not_found' | 'throttled' | 'error';

const REFUSAL_STATES = {
	guest_questionnaires_expired: 'expired',
	guest_questionnaires_closed: 'closed',
	guest_questionnaires_deadline_passed: 'deadline',
	guest_questionnaire_refused: 'refused'
} as const satisfies Record<GuestQuestionnaireErrorCode, string>;

/** The event is `null` when it is gone; the questionnaire is named only by `refused`. */
function refusalContext(
	body: GuestQuestionnaireErrorSchema
): RefusalContext & { questionnaireName: string | null } {
	const { organization_slug: organizationSlug, event_slug: eventSlug } = body;
	return {
		eventName: body.event_name || null,
		event:
			organizationSlug && eventSlug
				? { organizationSlug, eventSlug, eventToken: body.event_token || null }
				: null,
		questionnaireName: body.questionnaire_name || null
	};
}

function refusal(error: unknown): ConfirmOutcome | null {
	if (isGuestQuestionnaireError(error)) {
		const state = REFUSAL_STATES[error.code];
		const { questionnaireName, ...context } = refusalContext(error);
		return state === 'refused'
			? { state, questionnaireName, detail: error.detail, ...context }
			: { state, ...context };
	}
	if (isGuestActionError(error) && error.code === 'guest_account_exists') {
		return { state: 'account_exists', detail: error.detail };
	}
	return null;
}

function confirmed(body: GuestQuestionnaireConfirmedSchema): ConfirmOutcome {
	return {
		state: 'confirmed',
		eventName: body.event_name,
		eventSlug: body.event_slug,
		organizationSlug: body.organization_slug,
		eventToken: body.event_token || null,
		requiresTicket: body.requires_ticket,
		needsReview: body.questionnaires.some((item) => item.requires_evaluation)
	};
}

function errorName(error: unknown): string {
	return error instanceof Error ? error.name : typeof error;
}

export async function confirmGuestAnswers(
	fetch: typeof globalThis.fetch,
	token: string
): Promise<ConfirmOutcome> {
	try {
		const res = await guestquestionnairelinkConfirmGuestQuestionnaires({ body: { token }, fetch });
		const status = res.response?.status;
		if (status === 200 && res.data) return confirmed(res.data);
		const refused = refusal(res.error);
		if (refused) return refused;
		if (status === 400 || status === 401 || status === 404 || status === 422) {
			return { state: 'invalid' };
		}
		if (status === 429) return { state: 'throttled' };
		log.warning('guest_answers_confirm_unexpected', { status });
	} catch (err) {
		log.warning('guest_answers_confirm_failed', { error_name: errorName(err) });
	}
	return { state: 'error' };
}

/** Takes only what the page shows, so that nothing else can reach the page data. */
function toView(body: GuestAnswersPageSchema): GuestAnswers {
	switch (body.state) {
		case 'deleted':
			return { state: 'deleted' };
		case 'pending':
		case 'submitted':
			return {
				state: body.state,
				eventName: body.event_name,
				organizationName: body.organization_name,
				questionnaires: body.questionnaires.map((item) => item.name),
				endsApprovalEverywhere: body.ends_approval_everywhere,
				keepsVerdict: body.keeps_verdict
			};
		default:
			log.warning('guest_answers_unreadable');
			return { state: 'error' };
	}
}

export async function getGuestAnswers(
	fetch: typeof globalThis.fetch,
	token: string
): Promise<GuestAnswers> {
	try {
		const res = await guestquestionnairelinkGetGuestAnswers({ query: { token }, fetch });
		const status = res.response?.status;
		if (status === 200 && res.data) return toView(res.data);
		// 422: the token does not have the shape of a token.
		if (status === 404 || status === 422) return { state: 'not_found' };
		if (status === 429) return { state: 'throttled' };
		log.warning('guest_answers_load_unexpected', { status });
	} catch (err) {
		log.warning('guest_answers_load_failed', { error_name: errorName(err) });
	}
	return { state: 'error' };
}

export async function deleteGuestAnswers(
	fetch: typeof globalThis.fetch,
	token: string
): Promise<DeleteAnswersOutcome> {
	try {
		const res = await guestquestionnairelinkDeleteGuestAnswers({ query: { token }, fetch });
		const status = res.response?.status;
		if (status === 204) return 'deleted';
		if (status === 404 || status === 422) return 'not_found';
		if (status === 429) return 'throttled';
		log.warning('guest_answers_delete_unexpected', { status });
	} catch (err) {
		log.warning('guest_answers_delete_failed', { error_name: errorName(err) });
	}
	return 'error';
}
