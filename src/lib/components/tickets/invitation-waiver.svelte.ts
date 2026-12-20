/**
 * Does the signed-in viewer hold an invitation to this event that waives the
 * purchase (`waives_purchase`)? Display only: the checkout sheet uses it to show
 * "Complimentary" for a one-place cart. It never changes the cart or the request.
 *
 * The invitations endpoint hides past events and invitations the viewer already
 * used (a pending, active or checked-in ticket, or a YES RSVP) by default, so a
 * used waiver is not returned. Keep those defaults: do not pass `include_past`
 * or `exclude_accepted`.
 */
import { createQuery } from '@tanstack/svelte-query';
import { dashboardDashboardInvitations } from '$lib/api/generated/sdk.gen';

interface Options {
	getEventId: () => string;
	getAccessToken: () => string | null;
	/** Signed-in, non-guest viewer AND the event has purchasable ticket tiers. */
	getEnabled: () => boolean;
}

export function createInvitationWaiver(options: Options): { readonly waivesPurchase: boolean } {
	const query = createQuery(() => {
		const token = options.getAccessToken();
		const eventId = options.getEventId();
		return {
			queryKey: ['invitation-waiver', eventId, token ? 'auth' : 'anon'],
			queryFn: async () => {
				const res = await dashboardDashboardInvitations({
					query: { event_id: eventId },
					headers: { Authorization: `Bearer ${token}` }
				});
				if (res.error) throw res.error;
				return res.data;
			},
			enabled: options.getEnabled() && !!token,
			retry: false
		};
	});

	return {
		get waivesPurchase(): boolean {
			// Loading or failed: false, so the normal price shows.
			return query.isSuccess && (query.data?.results ?? []).some((i) => i.waives_purchase);
		}
	};
}
