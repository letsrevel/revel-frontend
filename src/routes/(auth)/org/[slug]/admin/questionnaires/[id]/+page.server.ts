import * as m from '$lib/paraglide/messages.js';
import { error, isHttpError } from '@sveltejs/kit';
import { questionnaireGetOrgQuestionnaire } from '$lib/api/generated/sdk.gen';
import type { PageServerLoad } from './$types';
import { extractErrorMessage } from '$lib/utils/errors';
import { log } from '$lib/server/logger';
import { loaderErrorStatus } from '$lib/server/load-errors';

export const load: PageServerLoad = async ({ locals, params, fetch }) => {
	const user = locals.user;

	if (!user) {
		throw error(401, m['serverErrors.common.unauthorized']());
	}

	try {
		// Fetch the organization questionnaire with all details
		const response = await questionnaireGetOrgQuestionnaire({
			fetch,
			path: { org_questionnaire_id: params.id },
			headers: { Authorization: `Bearer ${user.accessToken}` }
		});

		if (response.error) {
			const status = loaderErrorStatus(response.response?.status);
			log.error('questionnaire_load_failed', {
				questionnaireId: params.id,
				status: response.response?.status,
				error: response.error
			});
			const fallback =
				status === 404
					? m['serverErrors.common.questionnaireNotFound']()
					: m['serverErrors.common.loadQuestionnaireFailed']();
			throw error(status, extractErrorMessage(response.error, fallback));
		}

		const questionnaire = response.data;

		// We need to get the organization ID from somewhere
		// Since we have the slug, let's fetch the organization or use parent layout data
		// For now, we'll need to add this to the layout or pass it differently
		// The organizationId will come from the parent layout

		// Return questionnaire data
		return {
			questionnaire,
			organizationSlug: params.slug
		};
	} catch (err) {
		if (isHttpError(err)) throw err;
		// Unexpected failures (network, 5xx) are not a missing questionnaire —
		// don't mask outages as 404.
		log.error('questionnaire_load_failed', { error: err, questionnaireId: params.id });
		throw error(500, m['serverErrors.common.loadQuestionnaireFailed']());
	}
};
