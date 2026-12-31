import * as m from '$lib/paraglide/messages.js';
import { error } from '@sveltejs/kit';
import {
	eventpublicattendanceGetQuestionnaire,
	eventpublicdiscoveryGetEventTokenDetails,
	eventpublicguestquestionnaireListGuestQuestionnaires
} from '$lib/api/client';
import type { EventDetailSchema, QuestionnaireSchema } from '$lib/api/generated/types.gen';
import { log } from '$lib/server/logger';
import { throwIfTransientUpstream } from '$lib/server/upstream';
import { isPassFlowReturnTarget } from '$lib/utils/internal-return-url';
import { safeReturnUrl } from '$lib/utils/safe-redirect';

/** What a visitor without an account gets on the questionnaire page. */
export type GuestQuestionnaireFlow =
	| { state: 'open'; questionnaires: QuestionnaireSchema[]; eventToken: string | null }
	| { state: 'needs_account' | 'closed' | 'deadline' };

export interface GuestQuestionnaireResult {
	/** The questionnaire of the URL: the page title uses its name. */
	questionnaire: QuestionnaireSchema;
	guest: GuestQuestionnaireFlow;
}

interface GuestQuestionnaireRequest {
	fetch: typeof globalThis.fetch;
	event: { id: string; start: string; apply_before?: string | null };
	questionnaireId: string;
	eventToken: string | null;
}

/** A series pass sends its buyer here with a `returnUrl`. A pass needs an account. */
export function comesFromSeriesPass(url: URL): boolean {
	return isPassFlowReturnTarget(safeReturnUrl(url.searchParams.get('returnUrl'), ''));
}

function hasFileQuestion(questionnaire: QuestionnaireSchema): boolean {
	return [questionnaire, ...(questionnaire.sections ?? [])].some(
		(part) => (part.file_upload_questions?.length ?? 0) > 0
	);
}

/** The guest flow for this questionnaire. Null when the visitor must log in. */
export async function loadGuestQuestionnaires({
	fetch,
	event,
	questionnaireId,
	eventToken
}: GuestQuestionnaireRequest): Promise<GuestQuestionnaireResult | null> {
	const headers: Record<string, string> = eventToken ? { 'X-Event-Token': eventToken } : {};

	const list = await eventpublicguestquestionnaireListGuestQuestionnaires({
		fetch,
		path: { event_id: event.id },
		headers
	});
	if (!list.data) {
		log.error('guest_questionnaire_list_failed', { error: list.error, eventId: event.id });
		throwIfTransientUpstream(list.response);
		// No response at all is a network failure, not a reason to ask for a login.
		if (!list.response) throw error(404, m['serverErrors.common.questionnaireNotFound']());
		return null;
	}

	// Not in the list: for example a feedback questionnaire, which needs an account.
	const ids = list.data.questionnaires.map((item) => item.id);
	const position = ids.indexOf(questionnaireId);
	if (position === -1) return null;

	const questionnaires = await Promise.all(
		ids.map(async (id) => {
			const result = await eventpublicattendanceGetQuestionnaire({
				fetch,
				path: { event_id: event.id, questionnaire_id: id },
				headers
			});
			if (!result.data) {
				log.error('questionnaire_fetch_failed', { error: result.error, questionnaireId: id });
				throwIfTransientUpstream(result.response);
				throw error(404, m['serverErrors.common.questionnaireNotFound']());
			}
			return result.data;
		})
	);
	const questionnaire = questionnaires[position];

	if (!list.data.open) {
		// Without `apply_before` the answers close when the event starts, as in the backend.
		const deadlinePassed = Date.parse(event.apply_before ?? event.start) < Date.now();
		const state = deadlinePassed
			? 'deadline'
			: questionnaires.some(hasFileQuestion)
				? 'needs_account'
				: 'closed';
		return { questionnaire, guest: { state } };
	}

	return {
		questionnaire,
		guest: {
			state: 'open',
			questionnaires,
			eventToken: await tokenOfThisEvent(fetch, event.id, eventToken)
		}
	};
}

/**
 * The token goes to the browser only when it is for this event: the cookie is global,
 * so it can belong to another one.
 */
async function tokenOfThisEvent(
	fetch: typeof globalThis.fetch,
	eventId: string,
	eventToken: string | null
): Promise<string | null> {
	if (!eventToken) return null;
	try {
		const { data } = await eventpublicdiscoveryGetEventTokenDetails({
			fetch,
			path: { token_id: eventToken },
			headers: { 'X-Event-Token': eventToken }
		});
		return data?.event === eventId ? eventToken : null;
	} catch (err) {
		log.error('event_token_details_fetch_failed', { error: err });
		return null;
	}
}

/**
 * The questionnaire that the event page offers to a guest, or null. No request when
 * the event does not take answers of guests. Never rejects: the card is an extra, so
 * its failure must not break the event page.
 */
export async function firstGuestQuestionnaireId(
	fetch: typeof globalThis.fetch,
	event: Pick<EventDetailSchema, 'id' | 'can_attend_without_login' | 'accept_guest_questionnaires'>,
	headers: Record<string, string>
): Promise<string | null> {
	if (!event.can_attend_without_login || !event.accept_guest_questionnaires) return null;
	try {
		const { data, error: failure } = await eventpublicguestquestionnaireListGuestQuestionnaires({
			fetch,
			path: { event_id: event.id },
			headers
		});
		if (!data) {
			log.error('guest_questionnaire_list_failed', { error: failure, eventId: event.id });
			return null;
		}
		return data.open ? (data.questionnaires[0]?.id ?? null) : null;
	} catch (err) {
		log.error('guest_questionnaire_list_failed', { error: err, eventId: event.id });
		return null;
	}
}
