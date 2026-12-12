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
export function isMembershipProfileBlock(body: unknown): body is MembershipProfileBlock {
	if (!body || typeof body !== 'object') return false;
	const verdict = body as Partial<MembershipEligibilitySchema>;
	return typeof verdict.allowed === 'boolean' && verdict.next_step === 'complete_profile';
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
