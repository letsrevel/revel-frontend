import type { PageServerLoad } from './$types';
import {
	notificationpreferenceGetPreferences,
	userpreferencesGetGeneralPreferences
} from '$lib/api/generated';
import { log } from '$lib/server/logger';
import { plainOrNull } from '$lib/utils/plain-data';

export const load: PageServerLoad = async ({ cookies, fetch }) => {
	const accessToken = cookies.get('access_token');

	if (!accessToken) {
		return {
			notificationPreferences: null,
			generalPreferences: null
		};
	}

	try {
		const [notificationData, generalData] = await Promise.all([
			notificationpreferenceGetPreferences({
				fetch,
				headers: {
					Authorization: `Bearer ${accessToken}`
				}
			}),
			userpreferencesGetGeneralPreferences({
				fetch,
				headers: {
					Authorization: `Bearer ${accessToken}`
				}
			})
		]);

		return {
			notificationPreferences: plainOrNull(notificationData.data),
			generalPreferences: plainOrNull(generalData.data)
		};
	} catch (error) {
		log.error('preferences_fetch_failed', { error });
		return {
			notificationPreferences: null,
			generalPreferences: null
		};
	}
};

// No form actions needed - NotificationPreferencesForm handles API calls via TanStack Query
