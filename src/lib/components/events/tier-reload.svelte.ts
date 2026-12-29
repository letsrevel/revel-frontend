import { loadEventCheckboxes, type EventCheckboxes } from '$lib/utils/load-checkboxes';
import type { EventCart } from '../tickets/cart.svelte';

/**
 * Loads the boxes and tiers of the event again after a refused sale. A cart that
 * was emptied meanwhile (a sign-in empties it too) takes nothing: `stale`.
 */
export function createTierReload(cart: EventCart, eventId: string, eventToken?: string | null) {
	let pending = $state(false);

	return {
		get pending() {
			return pending;
		},
		async run(): Promise<EventCheckboxes | 'stale' | 'failed'> {
			const epoch = cart.epoch;
			const stale = () => cart.epoch !== epoch || cart.isEmpty;
			pending = true;
			try {
				const loaded = await loadEventCheckboxes({ eventId, eventToken, withTiers: true });
				return stale() ? 'stale' : loaded;
			} catch {
				return stale() ? 'stale' : 'failed';
			} finally {
				pending = false;
			}
		}
	};
}
