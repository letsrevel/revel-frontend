import * as m from '$lib/paraglide/messages.js';
import { toast } from 'svelte-sonner';

/**
 * A failed staff change. `refused` is true only when the server answered that it
 * did not save (a 4xx). After a lost response, a timeout or a server failure the
 * change can still be saved.
 */
export class StaffSaveError extends Error {
	readonly refused: boolean;

	constructor(reason: string | null | undefined, response: Response | undefined) {
		super(reason ?? '');
		this.name = 'StaffSaveError';
		const status = response?.status ?? 0;
		this.refused = status >= 400 && status < 500 && status !== 408;
	}
}

/**
 * Toast a failed staff change: `refusedTitle` plus the reason when the server
 * refused it, else a text that asks staff to reload and check. Returns true for
 * a refusal: the server is up and the data on screen can be old, so refresh it.
 * Do not refresh otherwise: during an outage that replaces the page with an error.
 */
export function toastStaffSaveError(error: unknown, refusedTitle: string): boolean {
	if (error instanceof StaffSaveError && error.refused) {
		toast.error(refusedTitle, { description: error.message || undefined });
		return true;
	}
	toast.error(m['staffSave.outcomeUnknown']());
	return false;
}
