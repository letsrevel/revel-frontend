import { resolve } from '$app/paths';

/**
 * Where a guest answers the questionnaires of an event, or null when the event
 * page has none to offer. `eventToken` is the checked invitation of this event. It
 * goes into the link, because the cookie can hold the invitation of another event.
 */
export function guestQuestionnaireHref(
	event: { slug: string; organization: { slug: string } },
	questionnaireId: string | null | undefined,
	eventToken?: string | null
): string | null {
	if (!questionnaireId) return null;
	const path = resolve('/(public)/events/[org_slug]/[event_slug]/questionnaire/[id]', {
		org_slug: event.organization.slug,
		event_slug: event.slug,
		id: questionnaireId
	});
	return eventToken ? `${path}?et=${encodeURIComponent(eventToken)}` : path;
}
