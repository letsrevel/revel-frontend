import * as m from '$lib/paraglide/messages.js';
import { fail, type Actions } from '@sveltejs/kit';
import {
	accountDeleteAccountRequest,
	accountExportData,
	attendeenamesharingGetSharing,
	attendeenamesharingSetSharing
} from '$lib/api/generated';
import { backendMessage } from '$lib/utils/api-error-detail';
import { isImpersonatedSessionError } from '$lib/utils/impersonation';
import { log } from '$lib/server/logger';
import { getApiFailure } from '$lib/server/api-result';
import { getFeatures } from '$lib/server/features';

import type { PageServerLoad } from './$types';

/**
 * Whether organizations may receive the user's name in webhook messages (#1371).
 * `null` means the state could not be read: the page still works and shows the
 * section with an error line and no toggle.
 *
 * Held behind the fail-closed `org_webhooks` platform flag: with it off (or
 * `/version` unreachable) the API is not called and the section is not shown.
 */
export const load: PageServerLoad = async ({ cookies, fetch }) => {
	const features = await getFeatures(fetch);
	if (features.org_webhooks !== true) {
		return { attendeeNameSharing: null, attendeeNameSharingEnabled: false };
	}
	const accessToken = cookies.get('access_token');
	if (!accessToken) return { attendeeNameSharing: null, attendeeNameSharingEnabled: true };
	try {
		const result = await attendeenamesharingGetSharing({
			headers: { Authorization: `Bearer ${accessToken}` },
			// event.fetch so handleFetch forwards the tenant Origin (#1070)
			fetch
		});
		const failure = getApiFailure(result);
		if (failure || !result.data) {
			log.error('attendee_name_sharing_load_failed', { status: failure?.status });
			return { attendeeNameSharing: null, attendeeNameSharingEnabled: true };
		}
		return { attendeeNameSharing: result.data.shared, attendeeNameSharingEnabled: true };
	} catch (error) {
		log.error('attendee_name_sharing_load_failed', { error });
		return { attendeeNameSharing: null, attendeeNameSharingEnabled: true };
	}
};

export const actions: Actions = {
	setAttendeeNameSharing: async ({ cookies, fetch, request }) => {
		const features = await getFeatures(fetch);
		if (features.org_webhooks !== true) {
			return fail(404, {
				errors: { attendeeNames: m['accountPrivacyPage.attendeeNames.saveError']() }
			});
		}
		const accessToken = cookies.get('access_token');
		if (!accessToken) {
			return fail(401, {
				errors: { attendeeNames: m['accountPrivacyPage.attendeeNames.loginRequired']() }
			});
		}
		const value = (await request.formData()).get('shared');
		if (value !== 'true' && value !== 'false') {
			return fail(400, {
				errors: { attendeeNames: m['accountPrivacyPage.attendeeNames.saveError']() }
			});
		}
		try {
			const result = await attendeenamesharingSetSharing({
				body: { shared: value === 'true' },
				headers: { Authorization: `Bearer ${accessToken}` },
				fetch
			});
			const failure = getApiFailure(result);
			if (failure || !result.data) {
				log.error('attendee_name_sharing_save_failed', { status: failure?.status });
				return fail(500, {
					errors: { attendeeNames: m['accountPrivacyPage.attendeeNames.saveError']() }
				});
			}
			return { attendeeNamesSaved: true, shared: result.data.shared };
		} catch (error) {
			log.error('attendee_name_sharing_save_failed', { error });
			return fail(500, {
				errors: { attendeeNames: m['accountPrivacyPage.attendeeNames.saveError']() }
			});
		}
	},

	exportData: async ({ cookies, fetch }) => {
		const accessToken = cookies.get('access_token');

		if (!accessToken) {
			return fail(401, {
				errors: {
					exportForm: m['serverErrors.account.exportLoginRequired']()
				}
			});
		}

		try {
			const result = await accountExportData({
				headers: {
					Authorization: `Bearer ${accessToken}`
				},
				// event.fetch so handleFetch forwards the tenant Origin (#1070)
				fetch
			});

			// throwOnError is false: a 4xx/5xx is RETURNED, not thrown.
			const failure = getApiFailure(result);
			if (failure) {
				log.error('data_export_request_failed', { status: failure.status, error: failure.body });

				// No response at all: never show the transport error text.
				if (failure.network) {
					return fail(500, {
						errors: { exportForm: m['serverErrors.account.exportFailed']() }
					});
				}

				// Rate limiting (429 Too Many Requests)
				if (failure.status === 429) {
					return fail(429, {
						errors: {
							exportForm:
								backendMessage(failure.body) ?? m['serverErrors.account.exportRateLimited']()
						}
					});
				}

				return fail(500, {
					errors: {
						exportForm: backendMessage(failure.body) ?? m['serverErrors.account.exportFailed']()
					}
				});
			}

			return {
				exportSuccess: true
			};
		} catch (error) {
			// Unexpected throw (not a request failure, which is returned above).
			log.error('data_export_request_failed', { error });
			return fail(500, {
				errors: {
					exportForm: m['serverErrors.account.exportFailed']()
				}
			});
		}
	},

	requestDeletion: async ({ cookies, fetch }) => {
		const accessToken = cookies.get('access_token');

		if (!accessToken) {
			return fail(401, {
				errors: {
					form: m['serverErrors.account.deleteLoginRequired']()
				}
			});
		}

		try {
			// Call backend API to send deletion confirmation email
			const result = await accountDeleteAccountRequest({
				headers: {
					Authorization: `Bearer ${accessToken}`
				},
				// event.fetch so handleFetch forwards the tenant Origin (#1070)
				fetch
			});

			// throwOnError is false: a 4xx/5xx is RETURNED, not thrown.
			const failure = getApiFailure(result);
			if (failure) {
				log.error('account_deletion_request_failed', {
					status: failure.status,
					error: failure.body
				});

				// No response at all: never show the transport error text.
				if (failure.network) {
					return fail(500, {
						errors: { form: m['serverErrors.account.unexpectedErrorTryLater']() }
					});
				}

				if (failure.status === 400) {
					return fail(400, {
						errors: {
							form: backendMessage(failure.body) ?? m['serverErrors.account.deleteBlockedByOrgs']()
						}
					});
				}

				if (failure.status === 403) {
					// An impersonated session may not delete the account: branch on the code.
					if (isImpersonatedSessionError(failure.body)) {
						return fail(403, { errors: { form: m['impersonation.actionUnavailable']() } });
					}
					return fail(403, {
						errors: {
							form:
								backendMessage(failure.body) ??
								m['serverErrors.account.deleteForbiddenActiveOrgs']()
						}
					});
				}

				return fail(500, {
					errors: {
						form:
							backendMessage(failure.body) ?? m['serverErrors.account.unexpectedErrorTryLater']()
					}
				});
			}

			return {
				success: true
			};
		} catch (error) {
			// Unexpected throw (not a request failure, which is returned above).
			log.error('account_deletion_request_failed', { error });
			return fail(500, {
				errors: {
					form: m['serverErrors.account.unexpectedErrorTryLater']()
				}
			});
		}
	}
};
