import { createQuery } from '@tanstack/svelte-query';
import { eventintegrationsListListings } from '$lib/api/generated/sdk.gen';
import { authStore } from '$lib/stores/auth.svelte';

/**
 * Whether the organization has an active listing connection, which decides the hint about
 * required checkboxes. Off without a saved event, while loading and after an error.
 * Call it during component init.
 */
export function createListingHint(eventId: () => string | null | undefined): {
	readonly show: boolean;
} {
	const query = createQuery(() => {
		const id = eventId();
		return {
			queryKey: ['event-admin', id, 'listings', 'connected'] as const,
			queryFn: async (): Promise<boolean> => {
				const res = await eventintegrationsListListings({ path: { event_id: id as string } });
				if (res.error || !res.data) throw new Error('Failed to load listings');
				return res.data.some((listing) => listing.connection_status === 'active');
			},
			enabled: !!id && !!authStore.accessToken,
			retry: false
		};
	});
	return {
		get show() {
			return query.data === true;
		}
	};
}
