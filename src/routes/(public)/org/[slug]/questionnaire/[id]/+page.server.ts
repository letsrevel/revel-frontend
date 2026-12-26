import { isMissingParam } from '$lib/server/missing-slug';
import * as m from '$lib/paraglide/messages.js';
import type { PageServerLoad } from './$types';
import { error, redirect } from '@sveltejs/kit';
import { canonicalTenantRedirect } from '$lib/server/tenant-canonical';
import {
	organizationGetOrganization,
	organizationListMembershipTiers,
	memembershipquestionnaireGetMembershipQuestionnaire
} from '$lib/api';
import { loginHref } from '$lib/utils/safe-redirect';
import type { QuestionnaireTier } from '$lib/utils/questionnaire-join';
import { log } from '$lib/server/logger';
import { throwIfTransientUpstream } from '$lib/server/upstream';
import { getTurnstileSiteKey } from '$lib/server/features';

export const load: PageServerLoad = async ({ params, locals, fetch, url }) => {
	const { slug, id: questionnaireId } = params;

	if (isMissingParam(slug)) {
		throw error(404, m['serverErrors.common.organizationNotFound']());
	}

	// Public, cached `/version` lookup; fail-safe (null on error), never rejects.
	const turnstileSiteKeyPromise = getTurnstileSiteKey(fetch);

	// Auth is optional for the org lookup — a private org is still 404 for guests,
	// and the redirect below sends them to log in either way.
	const headers: HeadersInit = {};
	if (locals.user?.accessToken) {
		headers['Authorization'] = `Bearer ${locals.user.accessToken}`;
	}

	const {
		data: organization,
		error: orgError,
		response: orgResponse
	} = await organizationGetOrganization({
		fetch,
		path: { slug },
		headers
	});

	if (orgError || !organization) {
		log.error('membership_questionnaire_org_fetch_failed', { error: orgError, slug });
		throwIfTransientUpstream(orgResponse);
		throw error(404, m['serverErrors.common.organizationNotFound']());
	}

	canonicalTenantRedirect(locals, organization, url);

	// The membership questionnaire endpoint is authenticated; bounce guests to login
	// and bring them straight back here afterwards.
	if (!locals.user) {
		throw redirect(
			302,
			// `url.search` keeps a nested `?returnUrl=` (the event the applicant came
			// from) alive across the login round trip; encoding the whole path+query
			// once makes it one opaque value for the login page.
			loginHref(`/org/${slug}/questionnaire/${questionnaireId}${url.search}`)
		);
	}

	// Only a HINT for the join step after an auto-accepted questionnaire (#1437):
	// which tier the applicant came from, and whether it can be joined in one click.
	// Non-fatal, so an outage only costs the one-click join, never the page.
	// Started now and awaited last, so it runs in parallel with the questionnaire fetch;
	// it never rejects, so an early 404 below leaves no unhandled promise.
	const tiersPromise = (async (): Promise<QuestionnaireTier[]> => {
		try {
			const response = await organizationListMembershipTiers({ fetch, path: { slug }, headers });
			if (response.error) {
				log.warning('membership_questionnaire_tiers_fetch_failed', {
					error: response.error,
					slug
				});
			}
			return (response.data ?? []).flatMap((tier) =>
				tier.id
					? [
							{
								id: tier.id,
								questionnaire_id: tier.questionnaire_id ?? null,
								requires_approval: tier.requires_approval,
								has_plans: tier.plans.length > 0
							}
						]
					: []
			);
		} catch (err) {
			log.warning('membership_questionnaire_tiers_fetch_failed', { error: err, slug });
			return [];
		}
	})();

	// 404s unless this is the org's membership questionnaire (or a tier override) —
	// unrelated org questionnaires are deliberately unreachable here.
	const {
		data: questionnaire,
		error: questionnaireError,
		response: questionnaireResponse
	} = await memembershipquestionnaireGetMembershipQuestionnaire({
		fetch,
		path: { slug, questionnaire_id: questionnaireId },
		headers: {
			Authorization: `Bearer ${locals.user.accessToken}`
		}
	});

	if (questionnaireError || !questionnaire) {
		log.error('membership_questionnaire_fetch_failed', {
			error: questionnaireError,
			slug,
			questionnaireId
		});
		throwIfTransientUpstream(questionnaireResponse);
		throw error(404, m['serverErrors.common.questionnaireNotFound']());
	}

	const tiers = await tiersPromise;

	return {
		turnstileSiteKey: await turnstileSiteKeyPromise,
		tiers,
		organization: {
			id: organization.id,
			name: organization.name,
			slug: organization.slug,
			// Feeds the band's decorative LogoChip — which renders nothing when
			// both are null (sticker-chip rule), so no fallback is needed here.
			logo: organization.logo ?? null,
			logo_thumbnail_url: organization.logo_thumbnail_url ?? null
		},
		brandTheme: organization.brand_theme ?? null,
		questionnaire
	};
};
