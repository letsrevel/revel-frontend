import * as m from '$lib/paraglide/messages.js';
import { toast } from 'svelte-sonner';

/** What staff just did for the banned person. The action itself succeeded. */
export type BannedHolderAction = 'ticketPayment' | 'passPayment' | 'checkIn' | 'sale' | 'rsvp';

/** A toast raised behind a modal that is still closing may not be announced. */
const DIALOG_EXIT_MS = 200;

// The warnings of this session, waiting and on screen.
const timers = new Set<ReturnType<typeof setTimeout>>();
const shown = new Set<string | number>();

/**
 * The warning text. It names the organization, because the toast stays on screen
 * when staff open another one; without a name it says "your organization".
 */
export function bannedHolderMessage(
	action: BannedHolderAction,
	organizationName: string | null | undefined
): string {
	const organization = organizationName?.trim();
	const from = organization
		? m['bannedBuyer.fromOrganization']({ organization })
		: m['bannedBuyer.fromYourOrganization']();
	switch (action) {
		case 'ticketPayment':
			return m['bannedBuyer.ticketWarning']({ from });
		case 'passPayment':
			return m['bannedBuyer.passWarning']({ from });
		case 'checkIn':
			return m['bannedBuyer.checkInWarning']({ from });
		case 'sale':
			return m['bannedBuyer.saleWarning']({ from });
		case 'rsvp':
			return m['bannedBuyer.rsvpWarning']({ from });
	}
}

/**
 * Warns staff that the person they just handled is banned. The toast stays until
 * staff close it. `name` tells them which row it was about.
 */
export function warnBannedHolder(message: string, name: string | undefined): void {
	const timer = setTimeout(() => {
		timers.delete(timer);
		shown.add(
			toast.warning(message, {
				description: name,
				duration: Number.POSITIVE_INFINITY,
				closeButton: true
			})
		);
	}, DIALOG_EXIT_MS);
	timers.add(timer);
}

/** Remove every warning when the session ends: the next person must not see them. */
export function dismissBannedWarnings(): void {
	timers.forEach(clearTimeout);
	timers.clear();
	shown.forEach((id) => toast.dismiss(id));
	shown.clear();
}
