import { describe, expect, it } from 'vitest';
import * as m from '$lib/paraglide/messages.js';
import type { MembershipEligibilitySchema } from '$lib/api/generated/types.gen';
import {
	isInstantJoinVerdict,
	joinsOnQuestionnaireApproval,
	membershipFlowOutcome,
	membershipFlowSteps,
	membershipFlowSummary,
	type MembershipFlow
} from './membership-flow';

const flow = (over: Partial<MembershipFlow> = {}): MembershipFlow => ({
	hasQuestionnaire: false,
	requiresApproval: false,
	isPaid: false,
	...over
});

const verdict = (over: Partial<MembershipEligibilitySchema> = {}): MembershipEligibilitySchema =>
	({ allowed: true, ...over }) as MembershipEligibilitySchema;

describe('membershipFlowOutcome', () => {
	it('joins right away with no approval and no plan', () => {
		expect(membershipFlowOutcome(flow())).toBe('join');
	});
	it('reviews the application when approval is required', () => {
		expect(membershipFlowOutcome(flow({ requiresApproval: true }))).toBe('review');
	});
	it('asks for payment on a paid tier (online or offline plan alike)', () => {
		expect(membershipFlowOutcome(flow({ isPaid: true }))).toBe('pay');
	});
	it('reviews before payment on a paid tier with approval', () => {
		expect(membershipFlowOutcome(flow({ isPaid: true, requiresApproval: true }))).toBe(
			'review_then_pay'
		);
	});
	it('never answers join for a paid tier', () => {
		for (const requiresApproval of [true, false]) {
			for (const hasQuestionnaire of [true, false]) {
				expect(
					membershipFlowOutcome(flow({ isPaid: true, requiresApproval, hasQuestionnaire }))
				).not.toBe('join');
			}
		}
	});
});

describe('membershipFlowSteps', () => {
	it('is one step without a questionnaire', () => {
		expect(membershipFlowSteps(flow())).toEqual([m['membershipFlow.stepJoin']()]);
	});
	it('lists questionnaire, answer review, then the outcome', () => {
		expect(membershipFlowSteps(flow({ hasQuestionnaire: true }))).toEqual([
			m['membershipFlow.stepQuestionnaire'](),
			m['membershipFlow.stepAnswersReview'](),
			m['membershipFlow.stepJoin']()
		]);
	});
	it('ends with the application review when approval is required', () => {
		const steps = membershipFlowSteps(flow({ hasQuestionnaire: true, requiresApproval: true }));
		expect(steps.at(-1)).toBe(m['membershipFlow.stepReview']());
	});
	it('ends with payment on a paid tier', () => {
		const steps = membershipFlowSteps(flow({ hasQuestionnaire: true, isPaid: true }));
		expect(steps.at(-1)).toBe(m['membershipFlow.stepPay']());
	});
	it('ends with review then payment on a paid tier with approval', () => {
		const steps = membershipFlowSteps(
			flow({ hasQuestionnaire: true, isPaid: true, requiresApproval: true })
		);
		expect(steps.at(-1)).toBe(m['membershipFlow.stepReviewThenPay']());
	});
});

describe('isInstantJoinVerdict', () => {
	it('is true for an allowed verdict with no next step and no annotation', () => {
		expect(isInstantJoinVerdict(verdict())).toBe(true);
	});
	it('is false when the approval gate annotates the verdict', () => {
		expect(isInstantJoinVerdict(verdict({ reason_code: 'requires_approval' }))).toBe(false);
	});
	it('is false for a refusal (e.g. a tier that sells a plan)', () => {
		expect(
			isInstantJoinVerdict(verdict({ allowed: false, reason_code: 'tier_requires_subscription' }))
		).toBe(false);
	});
	it('is false when a next step is owed', () => {
		expect(isInstantJoinVerdict(verdict({ next_step: 'proceed_to_payment' }))).toBe(false);
		expect(isInstantJoinVerdict(verdict({ next_step: 'already_member' }))).toBe(false);
	});
	it('is false with no verdict', () => {
		expect(isInstantJoinVerdict(null)).toBe(false);
		expect(isInstantJoinVerdict(undefined)).toBe(false);
	});
});

describe('membershipFlowSummary', () => {
	it('says nobody can join when requests are off, whatever else is set', () => {
		expect(
			membershipFlowSummary({
				acceptsRequests: false,
				hasQuestionnaire: true,
				questionnaireName: 'Intro',
				requiresApproval: true
			})
		).toBe(m['membershipFlow.summaryClosed']());
	});
	it('says people join right away with no questionnaire and no review', () => {
		expect(
			membershipFlowSummary({
				acceptsRequests: true,
				hasQuestionnaire: false,
				questionnaireName: null,
				requiresApproval: false
			})
		).toBe(m['membershipFlow.summaryInstant']());
	});
	it('names the questionnaire before an instant join', () => {
		expect(
			membershipFlowSummary({
				acceptsRequests: true,
				hasQuestionnaire: true,
				questionnaireName: 'Intro',
				requiresApproval: false
			})
		).toBe(m['membershipFlow.summaryQuestionnaireInstant']({ questionnaire: 'Intro' }));
	});
	it('says the team reviews applications when review is on', () => {
		expect(
			membershipFlowSummary({
				acceptsRequests: true,
				hasQuestionnaire: false,
				questionnaireName: null,
				requiresApproval: true
			})
		).toBe(m['membershipFlow.summaryReview']());
	});
	it('names the questionnaire before the review', () => {
		expect(
			membershipFlowSummary({
				acceptsRequests: true,
				hasQuestionnaire: true,
				questionnaireName: 'Intro',
				requiresApproval: true
			})
		).toBe(m['membershipFlow.summaryQuestionnaireReview']({ questionnaire: 'Intro' }));
	});
	it('still says a questionnaire comes first when its name is unknown', () => {
		expect(
			membershipFlowSummary({
				acceptsRequests: true,
				hasQuestionnaire: true,
				questionnaireName: null,
				requiresApproval: false
			})
		).toBe(m['membershipFlow.summaryUnnamedQuestionnaireInstant']());
		expect(
			membershipFlowSummary({
				acceptsRequests: true,
				hasQuestionnaire: true,
				questionnaireName: null,
				requiresApproval: true
			})
		).toBe(m['membershipFlow.summaryUnnamedQuestionnaireReview']());
	});
});

describe('joins on questionnaire approval (#1450)', () => {
	const tier = { questionnaire_id: 'q1', requires_approval: false, plans: [] as unknown[] };
	it('has no Join step when the approval is the join', () => {
		expect(membershipFlowSteps(flow({ hasQuestionnaire: true, joinsOnApproval: true }))).toEqual([
			m['membershipFlow.stepQuestionnaire'](),
			m['membershipFlow.stepJoinOnApproval']()
		]);
	});
	it('ignores the flag when review or payment still follows', () => {
		const reviewed = flow({
			hasQuestionnaire: true,
			requiresApproval: true,
			joinsOnApproval: true
		});
		expect(membershipFlowSteps(reviewed)).toHaveLength(3);
		const paid = flow({ hasQuestionnaire: true, isPaid: true, joinsOnApproval: true });
		expect(membershipFlowSteps(paid)).toHaveLength(3);
	});
	it("is true only for the org's one tier with a questionnaire, no plan and no approval", () => {
		expect(joinsOnQuestionnaireApproval(tier, 1)).toBe(true);
		expect(joinsOnQuestionnaireApproval(tier, 2)).toBe(false);
		expect(joinsOnQuestionnaireApproval({ ...tier, questionnaire_id: null }, 1)).toBe(false);
		expect(joinsOnQuestionnaireApproval({ ...tier, requires_approval: true }, 1)).toBe(false);
		expect(joinsOnQuestionnaireApproval({ ...tier, plans: [{}] }, 1)).toBe(false);
	});
});
