import type { MembershipEligibilitySchema } from '$lib/api/generated/types.gen';
import * as m from '$lib/paraglide/messages.js';
import { getMembershipCtaKind } from '$lib/utils/membership-eligibility';

/**
 * What it takes to join one tier, as the copy needs it (#1437). Facts about the
 * tier (or, on the admin side, about the settings being edited), never about a
 * viewer: viewer state comes from the eligibility verdict.
 */
export interface MembershipFlow {
	hasQuestionnaire: boolean;
	requiresApproval: boolean;
	/** The tier sells a plan (online or offline): payment is part of joining. */
	isPaid: boolean;
}

/**
 * The last step of joining.
 *
 * - `join` — the person becomes a member right away
 * - `review` — the organization reviews the application first
 * - `pay` — the person pays for a plan
 * - `review_then_pay` — review comes first, payment after approval
 */
export type MembershipFlowOutcome = 'join' | 'review' | 'pay' | 'review_then_pay';

export function membershipFlowOutcome(flow: MembershipFlow): MembershipFlowOutcome {
	if (flow.isPaid) return flow.requiresApproval ? 'review_then_pay' : 'pay';
	return flow.requiresApproval ? 'review' : 'join';
}

function outcomeStep(outcome: MembershipFlowOutcome): string {
	switch (outcome) {
		case 'join':
			return m['membershipFlow.stepJoin']();
		case 'review':
			return m['membershipFlow.stepReview']();
		case 'pay':
			return m['membershipFlow.stepPay']();
		case 'review_then_pay':
			return m['membershipFlow.stepReviewThenPay']();
	}
}

/**
 * The steps of joining, in order, for the public tier card. Only a tier with a
 * questionnaire has more than one step; callers render the list only then.
 */
export function membershipFlowSteps(flow: MembershipFlow): string[] {
	const last = outcomeStep(membershipFlowOutcome(flow));
	if (!flow.hasQuestionnaire) return [last];
	return [m['membershipFlow.stepQuestionnaire'](), m['membershipFlow.stepAnswersReview'](), last];
}

/**
 * Does this verdict mean "press Join and you are a member"?
 *
 * A `join` verdict is allowed with no next step. The backend's manual-approval
 * gate annotates it with `requires_approval` when an application is owed
 * instead, so the annotation is the whole difference between an instant join
 * and an application.
 */
export function isInstantJoinVerdict(e: MembershipEligibilitySchema | null | undefined): boolean {
	if (!e) return false;
	return getMembershipCtaKind(e) === 'join' && e.reason_code !== 'requires_approval';
}

/** The admin settings as they stand in the form, inherited values already resolved. */
export interface MembershipFlowSettings {
	acceptsRequests: boolean;
	/** A questionnaire is configured (or inherited). */
	hasQuestionnaire: boolean;
	/**
	 * Its display name. Null when there is none, or when the questionnaire list
	 * did not load: then the sentence still says a questionnaire comes first.
	 */
	questionnaireName: string | null;
	requiresApproval: boolean;
}

/**
 * One sentence for the admin: what happens when someone joins with these
 * settings. Payment is left out on purpose: it is per plan, not per setting.
 */
export function membershipFlowSummary(settings: MembershipFlowSettings): string {
	if (!settings.acceptsRequests) return m['membershipFlow.summaryClosed']();
	const questionnaire = settings.questionnaireName;
	const review = settings.requiresApproval;
	if (!settings.hasQuestionnaire) {
		return review ? m['membershipFlow.summaryReview']() : m['membershipFlow.summaryInstant']();
	}
	if (!questionnaire) {
		return review
			? m['membershipFlow.summaryUnnamedQuestionnaireReview']()
			: m['membershipFlow.summaryUnnamedQuestionnaireInstant']();
	}
	return review
		? m['membershipFlow.summaryQuestionnaireReview']({ questionnaire })
		: m['membershipFlow.summaryQuestionnaireInstant']({ questionnaire });
}
