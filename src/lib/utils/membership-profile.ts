import { z } from 'zod';
import type { MembershipEligibilitySchema } from '$lib/api/generated/types.gen';
import { safeReturnUrl } from '$lib/utils/safe-redirect';

/**
 * The `gate` value the profile page reads to word its banner for an
 * organization's join requirement (#1455). The event requirement sends
 * `complete_profile` and keeps its event wording.
 */
export const MEMBERSHIP_PROFILE_GATE = 'membership_profile';

/** A membership verdict that asks for a complete profile before the join (#1455). */
export type MembershipProfileBlock = MembershipEligibilitySchema & {
	next_step: 'complete_profile';
};

/**
 * Is this body (a verdict, or a 400 error body) the organization's
 * complete-profile refusal? Keyed on the machine `next_step`, never on prose.
 *
 * The 400 bodies of `/apply`, `/subscribe` and the invite-link claim are unions
 * (a verdict or a flat `{detail}`/`{message}`), so the input is `unknown`.
 */
const profileBlockShape = z.object({
	allowed: z.boolean(),
	next_step: z.literal('complete_profile'),
	// Rendered as a list of labels: anything but strings is not a usable list.
	missing_profile_fields: z.array(z.string()).nullish()
});

export function isMembershipProfileBlock(body: unknown): body is MembershipProfileBlock {
	return profileBlockShape.safeParse(body).success;
}

/**
 * The profile page link that brings the user back to `returnPath` after saving.
 * `returnPath` goes through `safeReturnUrl`: only a same-origin path survives.
 */
export function membershipProfileHref(returnPath: string | null | undefined): string {
	const params = new URLSearchParams({ gate: MEMBERSHIP_PROFILE_GATE });
	if (returnPath) params.set('redirect', safeReturnUrl(returnPath, '/'));
	return `/account/profile?${params.toString()}`;
}
