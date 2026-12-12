import * as m from '$lib/paraglide/messages.js';
import type { ClaimResult } from '$lib/server/token-claim';
import { membershipProfileHref } from '$lib/utils/membership-profile';

interface ClaimFlashDeps {
	toast: {
		success(message: string): unknown;
		warning(
			message: string,
			options: {
				duration: number;
				action: { label: string; onClick: () => unknown };
			}
		): unknown;
	};
	goto: (href: string) => unknown;
}

/**
 * Show one toast per claim result read from the `claim_flash` cookie.
 * A refused organization claim that needs a complete profile gets a warning
 * with an action to the profile page. A plain failure shows nothing.
 */
export function showClaimFlashToasts(claims: ClaimResult[], { toast, goto }: ClaimFlashDeps): void {
	for (const claim of claims) {
		if (!claim.success && claim.type === 'organization' && claim.reason === 'complete_profile') {
			toast.warning(m['common.claimProfileRequired_organization'](), {
				duration: 15000,
				action: {
					label: m['membershipProfile.cta'](),
					onClick: () => goto(membershipProfileHref(null))
				}
			});
		} else if (claim.success && claim.name) {
			if (claim.type === 'organization') {
				toast.success(m['common.claimSuccess_organization']({ name: claim.name }));
			} else if (claim.type === 'event') {
				toast.success(m['common.claimSuccess_event']({ name: claim.name }));
			}
		}
	}
}
