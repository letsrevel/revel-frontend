import type {
	MembershipEligibilitySchema,
	MembershipNextStep,
	MembershipReasonCode
} from '$lib/api/generated/types.gen';
import * as m from '$lib/paraglide/messages.js';

/*
 * The localized sentence for a membership eligibility verdict. Split out of
 * `membership-eligibility.ts` (which re-exports both functions) to keep that
 * file under the length cap; the verdict-to-CTA mapping stays there.
 */

/**
 * Localized prose per reason code.
 *
 * Deliberately partial: `org_not_visible`, `tier_requires_subscription` and
 * `org_not_stripe_connected` are gate codes a plain join CTA never surfaces, so
 * they fall through to the backend `reason` string.
 *
 * `plan_not_online` is the exception that joined the list with #740. It became
 * reachable when `TierCard` started asking about a tier's OFFLINE plan (the only
 * way to get a verdict at all for a tier that sells nothing else), and gate #10
 * answers a cleared offline plan with exactly that code — so the CTA renders
 * this string, and it must say the same thing the plan card already says rather
 * than the backend's "not configured for online checkout".
 *
 * `membership_questionnaire_pending` is absent for a stronger reason: it is
 * UNREACHABLE here. The backend raises it from exactly one place
 * (`membership_manager/gates.py` `_block_pending`), which always pairs it with
 * `next_step=wait_for_questionnaire_evaluation` — and that step is in
 * WAIT_STEP_MESSAGES, which is consulted first. So every verdict carrying the
 * code resolved to `wait.questionnaire_evaluation` even while the entry existed;
 * removing it changed no (next_step, reason_code) pair the backend can emit.
 * Should a future gate ever emit the code bare, `_block` still ships its own
 * prose ("Waiting for questionnaire evaluation."), so the fallback says the same
 * thing in the backend's locale rather than the generic denial.
 */
const REASON_MESSAGES: Partial<Record<MembershipReasonCode, () => string>> = {
	blacklisted: () => m['membershipEligibility.reason.blacklisted'](),
	requires_verification: () => m['membershipEligibility.reason.requires_verification'](),
	whitelist_pending: () => m['membershipEligibility.reason.whitelist_pending'](),
	whitelist_rejected: () => m['membershipEligibility.reason.whitelist_rejected'](),
	already_active_member: () => m['membershipEligibility.reason.already_active_member'](),
	not_accepting_requests: () => m['membershipEligibility.reason.not_accepting_requests'](),
	tier_unavailable: () => m['membershipEligibility.reason.tier_unavailable'](),
	plan_unavailable: () => m['membershipEligibility.reason.plan_unavailable'](),
	plan_not_online: () => m['membershipEligibility.reason.plan_not_online'](),
	application_rejected: () => m['membershipEligibility.reason.application_rejected'](),
	membership_questionnaire_missing: () =>
		m['membershipEligibility.reason.membership_questionnaire_missing'](),
	membership_questionnaire_failed: () =>
		m['membershipEligibility.reason.membership_questionnaire_failed'](),
	membership_questionnaire_retake_cooldown: () =>
		m['membershipEligibility.reason.membership_questionnaire_retake_cooldown'](),
	// BE #812. Terminal by construction: the gate blocks with no next_step, so the
	// verdict resolves to `info` and this string is the entire UI. It must not
	// point anywhere — there is no per-member attempt reset in the backend, and
	// once the cap auto-rejects the application even staff cannot approve that row
	// ("Only pending applications can be approved").
	membership_questionnaire_attempts_exhausted: () =>
		m['membershipEligibility.reason.membership_questionnaire_attempts_exhausted'](),
	requires_approval: () => m['membershipEligibility.reason.requires_approval'](),
	requires_full_profile: () => m['membershipEligibility.reason.requires_full_profile'](),
	duplicate_active_subscription: () =>
		m['membershipEligibility.reason.duplicate_active_subscription'](),
	membership_paused: () => m['membershipEligibility.reason.membership_paused'](),
	awaiting_offline_payment: () => m['membershipEligibility.wait.offline_payment']()
};

/**
 * First-person copy for in-flight verdicts, keyed on the `wait_*` next steps.
 *
 * Live since BE #787/#788: a pending tier-less application arrives as
 * `wait_for_approval` + `requires_approval`. Consulted BEFORE REASON_MESSAGES —
 * see `getMembershipStatusMessage` for why the wait copy outranks the reason
 * copy whenever both are present.
 *
 * Deliberately partial. Two `wait_*` steps are excluded because their paired
 * reason code says something the wait copy cannot:
 * - `wait_to_retake_questionnaire` — `membership_questionnaire_retake_cooldown`
 *   keeps the dated "you can retake it later" copy.
 * - `wait_for_whitelist_approval` — `whitelist_pending` keeps the "verification"
 *   vocabulary shared with its neighbours `requires_verification` and
 *   `whitelist_rejected`, so the whole whitelist flow reads consistently.
 */
const WAIT_STEP_MESSAGES: Partial<Record<MembershipNextStep, () => string>> = {
	wait_for_questionnaire_evaluation: () =>
		m['membershipEligibility.wait.questionnaire_evaluation'](),
	wait_for_approval: () => m['membershipEligibility.wait.approval'](),
	wait_for_offline_payment: () => m['membershipEligibility.wait.offline_payment']()
};

/**
 * Human-readable, localized explanation of a membership eligibility verdict.
 *
 * Resolution order: the invite-link pair (see below) → the `wait_*` next-step
 * map → mapped `reason_code` → the backend-supplied `reason` prose → a generic
 * localized fallback. The FE-localized copy beats backend prose because the
 * backend renders it in its own locale.
 *
 * The wait map outranks the reason map because a `wait_*` step describes THIS
 * user's in-flight state while the paired reason code states the org's standing
 * policy — and the policy line reads wrong on a pending row. Since BE #787/#788
 * a pending tier-less application is `wait_for_approval` + `requires_approval`:
 * "Your application is with the organization for review" is right,
 * "Membership requests are approved by the organization" is not. The same holds
 * for `wait_for_questionnaire_evaluation` vs `membership_questionnaire_pending`,
 * where the wait copy is likewise first-person. Steps whose paired reason code
 * carries something the wait copy would lose are kept out of the map entirely —
 * see WAIT_STEP_MESSAGES for the two exclusions and why.
 *
 * `next_step === 'requires_invitation'` is NOT a blanket override. The backend
 * emits it only alongside `reason_code` `requires_verification` or
 * `not_accepting_requests` (`membership_manager/gates.py:143,191`), and only the
 * latter actually means "ask for an invite link" — a user who needs to verify
 * their account must be told to verify, not to chase an invite.
 */
export function getMembershipStatusMessage(e: MembershipEligibilitySchema): string {
	const invitesOnly =
		e.next_step === 'requires_invitation' &&
		(!e.reason_code || e.reason_code === 'not_accepting_requests');
	if (invitesOnly) {
		return m['membershipEligibility.reason.requires_invitation']();
	}
	const waiting = e.next_step ? WAIT_STEP_MESSAGES[e.next_step] : undefined;
	if (waiting) return waiting();
	const mapped = e.reason_code ? REASON_MESSAGES[e.reason_code] : undefined;
	if (mapped) return mapped();
	if (e.reason) return e.reason;
	return m['membershipEligibility.reason.generic']();
}

/**
 * Copy for the "application received" panel and application rows.
 *
 * Since BE #788 a pending application always arrives with an explicit
 * `wait_for_approval`, which `getMembershipStatusMessage` resolves to the same
 * wait copy — so the allowed-and-silent special case below is DEFENSIVE ONLY.
 * It is kept because these two call sites render for a known-pending row, where
 * a silent verdict can only mean "waiting", and falling through to the generic
 * "You can't join right now." would be actively wrong. Everything else defers
 * to getMembershipStatusMessage.
 */
export function getApplicationPendingMessage(e: MembershipEligibilitySchema): string {
	if (e.allowed && !e.next_step && !e.reason_code) {
		return m['membershipEligibility.wait.approval']();
	}
	return getMembershipStatusMessage(e);
}
