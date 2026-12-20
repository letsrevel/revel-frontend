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

/**
 * Query key of the waiver query, nested under `['event-status', eventId]` on
 * purpose: the waiver is one-shot, and the event page's ticket-changing paths
 * (inline checkout, reservation, failed Stripe session or resume, ticket or
 * reservation cancel) invalidate that prefix, so the waiver refetches with them.
 * Changes made on other pages are caught by the refetch on mount (staleTime 0).
 * Do not move it out from under the prefix.
 */
export function invitationWaiverKey(eventId: string): readonly unknown[] {
	return ['event-status', eventId, 'invitation-waiver'];
}

/**
 * Whether to ask for the waiver at all: a signed-in viewer (an anonymous buyer
 * is the only kind of guest; guests are never waived) on an event that sells
 * tickets and has tiers to buy.
 */
export function shouldProbeWaiver(opts: {
	isAuthenticated: boolean;
	requiresTicket: boolean;
	tierCount: number;
}): boolean {
	return opts.isAuthenticated && opts.requiresTicket && opts.tierCount > 0;
}

interface Options {
	getEventId: () => string;
	getAccessToken: () => string | null;
	/** Usually `shouldProbeWaiver(...)`; the query also needs an access token. */
	getEnabled: () => boolean;
}

export function createInvitationWaiver(options: Options): { readonly waivesPurchase: boolean } {
	const query = createQuery(() => {
		const token = options.getAccessToken();
		const eventId = options.getEventId();
		return {
			queryKey: [...invitationWaiverKey(eventId), token ? 'auth' : 'anon'],
			queryFn: async () => {
				const res = await dashboardDashboardInvitations({
					query: { event_id: eventId },
					headers: { Authorization: `Bearer ${token}` }
				});
				if (res.error) throw res.error;
				return res.data;
			},
			enabled: options.getEnabled() && !!token,
			retry: false,
			// Refetch on every mount: a cached "waived" must not outlive a purchase.
			staleTime: 0
		};
	});

	return {
		get waivesPurchase(): boolean {
			// Loading, refetching, paused (offline refetch: isFetching is false but
			// fetchStatus is 'paused') or failed: false, so the normal price shows. A cached
			// "waived" is never trusted while a refetch may be about to retract it.
			return (
				query.isSuccess &&
				query.fetchStatus === 'idle' &&
				(query.data?.results ?? []).some((i) => i.waives_purchase)
			);
		}
	};
}
