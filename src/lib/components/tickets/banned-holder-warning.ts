import { toast } from 'svelte-sonner';
import * as m from '$lib/paraglide/messages.js';

/**
 * Warns staff that the holder of a just-confirmed ticket is banned. The toast
 * stays until staff close it. `name` tells them which row it was about.
 */
export function warnBannedHolder(name: string | undefined): void {
	toast.warning(m['bannedBuyer.ticketWarning'](), {
		description: name,
		duration: Number.POSITIVE_INFINITY,
		closeButton: true
	});
}
