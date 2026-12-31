import { resolve } from '$app/paths';

/**
 * Where a guest answers the questionnaires of an event, or null when the event
 * page has none to offer. The invitation token needs no `?et=` here: the hooks
 * keep it in a cookie, which the questionnaire page reads.
 */
export function guestQuestionnaireHref(
	event: { slug: string; organization: { slug: string } },
	questionnaireId: string | null | undefined
): string | null {
	if (!questionnaireId) return null;
	return resolve('/(public)/events/[org_slug]/[event_slug]/questionnaire/[id]', {
		org_slug: event.organization.slug,
		event_slug: event.slug,
		id: questionnaireId
	});
}
