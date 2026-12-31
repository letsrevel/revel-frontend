import * as m from '$lib/paraglide/messages.js';
import type { PageServerLoad } from './$types';
import { error, redirect } from '@sveltejs/kit';
import { resolve } from '$app/paths';
import { canonicalTenantRedirect } from '$lib/server/tenant-canonical';
import {
	eventpublicdetailsGetEventBySlugs,
	eventpublicattendanceGetQuestionnaire
} from '$lib/api/client';
import { log } from '$lib/server/logger';
import { throwIfTransientUpstream } from '$lib/server/upstream';
import { loginRedirectPath } from '$lib/server/auth-guard';
import { getTurnstileSiteKey } from '$lib/server/features';
import { comesFromSeriesPass, loadGuestQuestionnaires } from '$lib/server/guest-questionnaires';
import { eventTokenFrom } from '$lib/server/token-claim';

export const load: PageServerLoad = async ({ params, locals, url, fetch, cookies }) => {
	const { org_slug, event_slug, id: questionnaireId } = params;

	// Public, cached `/version` lookup; fail-safe (null on error), never rejects.
	const turnstileSiteKeyPromise = getTurnstileSiteKey(fetch);

	// Prepare headers with authentication if user is logged in
	const headers: HeadersInit = {};
	if (locals.user?.accessToken) {
		headers['Authorization'] = `Bearer ${locals.user.accessToken}`;
	}
	// A guest can be invited to a private event.
	const eventToken = locals.user ? null : eventTokenFrom(url, cookies);
	if (eventToken) {
		headers['X-Event-Token'] = eventToken;
	}

	// Fetch the event to get its ID (pass auth to see private events)
	const {
		data: event,
		error: eventError,
		response: eventResponse
	} = await eventpublicdetailsGetEventBySlugs({
		fetch,
		path: { event_slug, org_slug },
		headers
	});

	if (eventError || !event) {
		log.error('questionnaire_event_fetch_failed', {
			error: eventError,
			orgSlug: org_slug,
			eventSlug: event_slug
		});
		throwIfTransientUpstream(eventResponse);
		// An ended invitation link, as on the event page.
		if (!locals.user && eventResponse?.status === 410) {
			throw error(410, m['serverErrors.common.invitationLinkInvalid']());
		}
		// An invited person logged in, but did not accept the invitation: the event page
		// takes the link of an account too, and offers to accept it.
		const invitation = url.searchParams.get('et');
		if (locals.user && invitation && eventResponse?.status === 404) {
			const eventPath = resolve('/(public)/events/[org_slug]/[event_slug]', {
				org_slug,
				event_slug
			});
			throw redirect(302, `${eventPath}?et=${encodeURIComponent(invitation)}`);
		}
		throw error(404, m['serverErrors.common.eventNotFound']());
	}

	canonicalTenantRedirect(locals, event.organization, url);

	const pageData = {
		event: {
			id: event.id,
			name: event.name,
			slug: event.slug,
			requires_ticket: event.requires_ticket,
			require_ticket_names: event.require_ticket_names,
			organization: {
				name: event.organization.name,
				slug: event.organization.slug,
				// Feeds the band's decorative LogoChip — which renders nothing when
				// both are null (sticker-chip rule), so no fallback is needed here.
				logo: event.organization.logo ?? null,
				logo_thumbnail_url: event.organization.logo_thumbnail_url ?? null
			}
		},
		brandTheme: event.organization.brand_theme ?? null
	};

	// Without an account only some events take answers; everyone else logs in.
	if (!locals.user) {
		const takesGuests =
			event.can_attend_without_login &&
			event.accept_guest_questionnaires &&
			!comesFromSeriesPass(url);
		const result = takesGuests
			? await loadGuestQuestionnaires({ fetch, event, questionnaireId, eventToken })
			: null;
		if (!result) {
			throw redirect(302, loginRedirectPath(url));
		}
		return { ...pageData, ...result, turnstileSiteKey: await turnstileSiteKeyPromise };
	}

	// Fetch the questionnaire
	const {
		data: questionnaire,
		error: questionnaireError,
		response: questionnaireResponse
	} = await eventpublicattendanceGetQuestionnaire({
		fetch,
		path: { event_id: event.id, questionnaire_id: questionnaireId },
		headers: {
			Authorization: `Bearer ${locals.user.accessToken}`
		}
	});

	if (questionnaireError || !questionnaire) {
		log.error('questionnaire_fetch_failed', { error: questionnaireError, questionnaireId });
		throwIfTransientUpstream(questionnaireResponse);
		throw error(404, m['serverErrors.common.questionnaireNotFound']());
	}

	return {
		...pageData,
		questionnaire,
		guest: null,
		turnstileSiteKey: await turnstileSiteKeyPromise
	};
};
