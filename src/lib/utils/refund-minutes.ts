import type { RefundPolicy, RefundPolicyTier } from '$lib/api/generated/types.gen';

/**
 * Longest self-cancellation deadline the backend accepts: 10 years of 366 days
 * (MAX_CANCELLATION_DEADLINE_MINUTES in revel-backend events/utils/refund_policy.py).
 */
export const MAX_CANCELLATION_DEADLINE_MINUTES = 10 * 366 * 24 * 60;

/**
 * A refund bracket's offset in minutes. Rows stored before the backend accepted
 * minutes (v3.23.0) may carry only `hours_before_event`.
 */
export function bracketMinutes(bracket: RefundPolicyTier): number {
	if (bracket.minutes_before_event != null) return bracket.minutes_before_event;
	if (bracket.hours_before_event != null) return bracket.hours_before_event * 60;
	return 0;
}

/** The tier's self-cancellation deadline in minutes (null = no deadline), with the same hours fallback. */
export function deadlineMinutes(tier: {
	cancellation_deadline_minutes?: number | null;
	cancellation_deadline_hours?: number | null;
}): number | null {
	if (tier.cancellation_deadline_minutes != null) return tier.cancellation_deadline_minutes;
	if (tier.cancellation_deadline_hours != null) return tier.cancellation_deadline_hours * 60;
	return null;
}

/**
 * The policy in the write shape: minutes only per bracket, never the deprecated
 * `hours_before_event`. The server returns both keys, so a policy the organizer
 * did not edit would otherwise go back with hours.
 */
export function toMinutesPolicy(policy: RefundPolicy): RefundPolicy {
	return {
		...policy,
		tiers: policy.tiers.map((t) => ({
			minutes_before_event: bracketMinutes(t),
			refund_percentage: t.refund_percentage
		}))
	};
}
