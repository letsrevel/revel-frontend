import { render, screen, waitFor, within } from '@testing-library/svelte';
import { userEvent } from '@testing-library/user-event';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { QueryClient } from '@tanstack/svelte-query';
import TierCard from './TierCard.svelte';
import QueryClientTestWrapper from '$lib/test-utils/QueryClientTestWrapper.svelte';
import { memembershipapplicationsGetJoinEligibility } from '$lib/api/generated/sdk.gen';
import type {
	MembershipEligibilitySchema,
	MySubscriptionSchema,
	PublicMembershipTierSchema,
	PublicPlanSchema
} from '$lib/api/generated/types.gen';
import * as m from '$lib/paraglide/messages.js';
import { NO_PLAN_VIEWER, type PlanViewer } from '$lib/utils/plan-cta-state';

vi.mock('$lib/stores/auth.svelte', () => ({
	authStore: { accessToken: 'test-token' }
}));

vi.mock('$app/navigation', () => ({
	invalidateAll: vi.fn()
}));

vi.mock('$lib/api/generated/sdk.gen', async (importOriginal) => ({
	...(await importOriginal<typeof import('$lib/api/generated/sdk.gen')>()),
	memembershipapplicationsGetJoinEligibility: vi.fn()
}));

function mockEligibility(overrides: Partial<MembershipEligibilitySchema> = {}) {
	vi.mocked(memembershipapplicationsGetJoinEligibility).mockResolvedValue({
		data: { allowed: true, organization_id: 'org-1', ...overrides },
		error: undefined,
		response: { ok: true } as unknown as Response
	} as unknown as Awaited<ReturnType<typeof memembershipapplicationsGetJoinEligibility>>);
}

function makePlan(overrides: Partial<PublicPlanSchema> = {}): PublicPlanSchema {
	return {
		id: 'plan-1',
		tier_id: 't-gold',
		tier_name: 'Gold',
		name: 'Monthly',
		description: null,
		price: '10.00',
		currency: 'EUR',
		period_unit: 'month',
		period_count: 1,
		payment_method: 'online',
		sales_status: 'open',
		sold_out: false,
		...overrides
	};
}

/** The requirement lines; the questionnaire steps list is a second list. */
function requirementsList(): HTMLElement {
	const list = screen.getAllByRole('list').find((el) => el.id.endsWith('-tier-requirements'));
	if (!list) throw new Error('requirements list not found');
	return list;
}

function makeTier(overrides: Partial<PublicMembershipTierSchema> = {}): PublicMembershipTierSchema {
	return {
		id: 't-gold',
		name: 'Gold',
		description: null,
		display_order: 0,
		requires_approval: false,
		questionnaire_id: null,
		plans: [],
		is_free: true,
		...overrides
	};
}

describe('TierCard', () => {
	let queryClient: QueryClient;

	beforeEach(() => {
		queryClient = new QueryClient({
			defaultOptions: { queries: { retry: false }, mutations: { retry: false } }
		});
		vi.clearAllMocks();
		mockEligibility();
	});

	function renderCard(props: Record<string, unknown> = {}) {
		return render(QueryClientTestWrapper, {
			props: {
				client: queryClient,
				component: TierCard,
				componentProps: {
					tier: makeTier(),
					organizationSlug: 'acme',
					organizationName: 'Acme',
					isAuthenticated: true,
					onSubscribe: vi.fn(),
					...props
				}
			}
		});
	}

	it('forwards the viewer standing so a member sees no Join on their own tier plans', () => {
		renderCard({
			tier: makeTier({
				plans: [makePlan({ payment_method: 'free', price: '0.00' })],
				is_free: true
			}),
			viewer: {
				isMember: true,
				membershipStatus: 'active',
				membershipTierId: 't-gold',
				isOwner: false
			}
		});

		expect(screen.getByText(m['membershipPlanCta.currentTier']())).toBeInTheDocument();
		expect(
			screen.queryByRole('button', { name: m['membershipPlans.subscribeCta']() })
		).not.toBeInTheDocument();
	});

	// A plan-less free tier has its own tier-level CTA; it must follow the
	// viewer's standing like a free plan card does (revel-backend#1518).
	describe('a plan-less tier', () => {
		const active: PlanViewer = {
			isMember: true,
			membershipStatus: 'active',
			membershipTierId: 't-other',
			isOwner: false
		};

		it('hides Join from an active member of ANOTHER tier and says why', () => {
			renderCard({ viewer: active });

			expect(screen.getByText(m['membershipPlanCta.freeOtherTierHelper']())).toBeInTheDocument();
			expect(screen.queryByRole('button', { name: /^join /i })).toBeNull();
		});

		it('renders nothing in the CTA slot for the owner (the page says it once)', () => {
			renderCard({ viewer: { ...NO_PLAN_VIEWER, isOwner: true }, showJoinCta: false });

			expect(screen.queryByText(m['membershipPlanCta.ownerNote']())).toBeNull();
			expect(screen.queryByRole('button', { name: /^join /i })).toBeNull();
		});

		it('tells an active member of THIS plan-less tier it is theirs, not Join', () => {
			renderCard({
				tier: makeTier({ id: 't-gold', name: 'Gold', plans: [] }),
				viewer: { ...active, membershipTierId: 't-gold' }
			});

			expect(screen.getByText(m['membershipPlanCta.ownTierHelper']())).toBeInTheDocument();
			// Names the tier, not a "plan" (this tier has none).
			expect(
				screen.getByRole('link', {
					name: m['membershipPlanCta.manageTierLinkAria']({ tier: 'Gold' })
				})
			).toBeInTheDocument();
			expect(screen.queryByRole('button', { name: /^join /i })).toBeNull();
		});

		it('shows the paused note to a paused member', () => {
			renderCard({ viewer: { ...active, membershipStatus: 'paused' } });

			expect(screen.getByText(m['membershipPlanCta.pausedNote']())).toBeInTheDocument();
		});

		it('keeps the ordinary CTA for a non-member', () => {
			renderCard({ viewer: NO_PLAN_VIEWER });

			expect(screen.queryByText(m['membershipPlanCta.freeOtherTierHelper']())).toBeNull();
			expect(screen.queryByText(m['membershipPlanCta.ownerNote']())).toBeNull();
		});
	});

	// The cards are peers in a grid, so each has to announce which tier it is
	// before anything inside it makes sense (WCAG 1.3.1).
	it('names itself after its tier', () => {
		renderCard({ tier: makeTier({ name: 'Supporter' }) });

		expect(screen.getByRole('article', { name: 'Supporter' })).toBeInTheDocument();
	});

	it('renders the tier description as markdown', () => {
		renderCard({ tier: makeTier({ description: 'Access to **everything**.' }) });

		expect(screen.getByText('everything').tagName).toBe('STRONG');
	});

	// Not colour: an icon plus its own words, so the state survives greyscale and
	// every form of colour blindness.
	it('states the approval gate in words', () => {
		renderCard({ tier: makeTier({ requires_approval: true }) });

		expect(screen.getByText(m['membershipTiers.requiresApproval']())).toBeInTheDocument();
	});

	it('links the questionnaire gate at the questionnaire itself', () => {
		renderCard({ tier: makeTier({ name: 'Gold', questionnaire_id: 'q-42' }) });

		expect(
			screen.getByRole('link', {
				name: m['membershipTiers.questionnaireLinkAria']({ tier: 'Gold' })
			})
		).toHaveAttribute(
			'href',
			`/org/acme/questionnaire/q-42?returnUrl=${encodeURIComponent('/org/acme/membership#tier-t-gold')}`
		);
	});

	it('anchors the card so the questionnaire can return to it', () => {
		const { container } = renderCard({ tier: makeTier({ questionnaire_id: 'q-42' }) });
		expect(container.querySelector('#tier-t-gold')).not.toBeNull();
	});

	it('marks a plan-less tier as free and still offers a join CTA', async () => {
		renderCard({ tier: makeTier({ name: 'Supporter', is_free: true, plans: [] }) });

		expect(screen.getByText(m['membershipTiers.freeBadge']())).toBeInTheDocument();
		expect(await screen.findByRole('button', { name: 'Join Supporter' })).toBeInTheDocument();
	});

	it('renders the plans of a paid tier and drops the free badge', () => {
		renderCard({
			tier: makeTier({
				is_free: false,
				plans: [makePlan({ id: 'p-1', name: 'Monthly' })]
			})
		});

		expect(screen.getByRole('heading', { level: 4, name: 'Monthly' })).toBeInTheDocument();
		expect(screen.queryByText(m['membershipTiers.freeBadge']())).toBeNull();
	});

	// Owner/staff: the page is configuration to them. Suppressed here rather than
	// in the CTA so no eligibility request is made at all.
	it('asks nothing and offers nothing when the join CTA is suppressed', async () => {
		renderCard({ showJoinCta: false });

		await waitFor(() => {
			expect(vi.mocked(memembershipapplicationsGetJoinEligibility)).not.toHaveBeenCalled();
		});
		expect(screen.queryByRole('button', { name: /^join /i })).toBeNull();
	});

	// The viewer already holds a non-terminal subscription (e.g. an offline one
	// awaiting payment): the plan cards explain it, so the tier-level CTA would
	// only contradict them ("You already have an active subscription...").
	it('omits the tier CTA while the viewer holds a live subscription', async () => {
		const sub = {
			id: 'sub-1',
			status: 'pending',
			plan_id: 'plan-1'
		} as unknown as MySubscriptionSchema;
		renderCard({ subscription: sub, tier: makeTier({ plans: [makePlan()] }) });

		// Let any (wrongly mounted) CTA settle its eligibility query first.
		await new Promise((resolve) => setTimeout(resolve, 50));
		expect(vi.mocked(memembershipapplicationsGetJoinEligibility)).not.toHaveBeenCalled();
		expect(screen.queryByRole('button', { name: /^join /i })).toBeNull();
		expect(screen.queryByText(/already have an active subscription/i)).toBeNull();
	});

	// Plan-less tiers have no plan cards to explain the subscription, so the CTA
	// verdict must survive a live subscription.
	it('keeps the tier CTA for a plan-less tier even with a live subscription', async () => {
		const sub = {
			id: 'sub-1',
			status: 'pending',
			plan_id: 'plan-1'
		} as unknown as MySubscriptionSchema;
		renderCard({ subscription: sub, tier: makeTier({ plans: [] }) });

		await waitFor(() => {
			expect(vi.mocked(memembershipapplicationsGetJoinEligibility)).toHaveBeenCalled();
		});
	});

	// A tier the backend serialized without an id cannot be applied to (there is no
	// `tier_id` to post), so it must not grow a button that could only fail.
	it('omits the CTA for a tier with no id', async () => {
		renderCard({ tier: makeTier({ id: null }) });

		await waitFor(() => {
			expect(vi.mocked(memembershipapplicationsGetJoinEligibility)).not.toHaveBeenCalled();
		});
		expect(screen.queryByRole('button', { name: /^join /i })).toBeNull();
	});

	// #733. The tier's own fields say the tier IS GATED; only a verdict says this
	// VIEWER is behind the gate — and for a monetized tier that verdict has to
	// name a plan, because the backend's TierAvailabilityGate short-circuits a
	// plan-less check on any tier that sells something, long before the
	// questionnaire and approval gates run.
	describe('a gated, priced tier', () => {
		const gatedPaidTier = () =>
			makeTier({
				is_free: false,
				questionnaire_id: 'q-42',
				plans: [makePlan({ id: 'p-1', name: 'Monthly', price: '10.00' })]
			});

		it('asks about a plan, not just the tier', async () => {
			mockEligibility({ allowed: false, reason_code: 'membership_questionnaire_missing' });
			renderCard({ tier: gatedPaidTier() });

			await waitFor(() => {
				expect(vi.mocked(memembershipapplicationsGetJoinEligibility)).toHaveBeenCalledWith(
					expect.objectContaining({ query: { tier_id: 't-gold', plan_id: 'p-1' } })
				);
			});
		});

		it('withdraws Subscribe and leaves the questionnaire as the only thing to press', async () => {
			mockEligibility({
				allowed: false,
				reason_code: 'membership_questionnaire_missing',
				next_step: 'submit_questionnaire',
				questionnaire_id: 'q-42'
			});
			renderCard({ tier: gatedPaidTier() });

			await waitFor(() => {
				expect(screen.queryByRole('button', { name: /subscribe/i })).toBeNull();
			});
			// The plan card says its CTA is gone and points at the one tier-level
			// note that holds the reason (#1159)…
			const note = screen.getByText(m['membershipPlans.gatedSubscribeHelper'](), { exact: false });
			const reason = m['membershipEligibility.reason.membership_questionnaire_missing']();
			expect(screen.getAllByText(reason, { exact: false })).toHaveLength(1);
			expect(
				document.getElementById(note.getAttribute('aria-describedby') as string)
			).toHaveTextContent(reason);
			// The price the member is working toward is still on the card…
			expect(screen.getByText('€10.00 / month')).toBeInTheDocument();
			// …and the way forward is the gate's own link.
			expect(
				screen.getByRole('link', {
					name: m['membershipTiers.questionnaireLinkAria']({ tier: 'Gold' })
				})
			).toHaveAttribute(
				'href',
				`/org/acme/questionnaire/q-42?returnUrl=${encodeURIComponent('/org/acme/membership#tier-t-gold')}`
			);
		});

		// The crux, in the direction that matters most: a member who has already
		// passed the questionnaire must still be able to pay.
		it('keeps Subscribe for a viewer who has cleared the gate', async () => {
			mockEligibility({ allowed: true, next_step: 'proceed_to_payment', plan_id: 'p-1' });
			renderCard({ tier: gatedPaidTier() });

			expect(await screen.findByRole('button', { name: /subscribe/i })).toBeEnabled();
		});

		// #735. Manual approval arrives from PaymentReadyGate as
		// `submit_application` — apply, be approved, then pay. Unlike the
		// questionnaire above there is no link anywhere on the tier to press, so
		// withdrawing Subscribe and stopping there (all #733 did) left the tier
		// with no affordance at all. The plan card now offers the application.
		const approvalTier = () =>
			makeTier({
				is_free: false,
				requires_approval: true,
				plans: [makePlan({ id: 'p-1', name: 'Monthly' })]
			});

		it('offers to apply — with the plan — when approval is outstanding', async () => {
			mockEligibility({
				allowed: false,
				reason_code: 'requires_approval',
				next_step: 'submit_application'
			});
			renderCard({ tier: approvalTier() });

			expect(
				await screen.findByRole('button', {
					name: m['membershipPlans.applyCtaAria']({ plan: 'Monthly' })
				})
			).toBeEnabled();
			// The dead Subscribe stays gone: `/subscribe` runs the same gates.
			expect(screen.queryByRole('button', { name: /subscribe/i })).toBeNull();
			// And the tier CTA below points at the plans rather than offering a
			// second, plan-less application the backend would refuse.
			expect(screen.getByRole('note')).toHaveTextContent(
				m['membershipEligibility.applyChoosePlan']()
			);
		});

		// The round trip that made #735 a bug rather than a cosmetic gap: the
		// dialog the plan card opens has to carry the plan, or the backend refuses
		// the application on a monetized tier.
		it('opens the application dialog for the plan that was pressed', async () => {
			const user = userEvent.setup();
			mockEligibility({
				allowed: false,
				reason_code: 'requires_approval',
				next_step: 'submit_application'
			});
			renderCard({ tier: approvalTier() });

			await user.click(
				await screen.findByRole('button', {
					name: m['membershipPlans.applyCtaAria']({ plan: 'Monthly' })
				})
			);

			const dialog = await screen.findByRole('dialog');
			expect(dialog).toHaveTextContent(m['membershipApply.titleTier']({ tier: 'Gold' }));
			expect(dialog).toHaveTextContent(
				m['membershipApply.forPlan']({ orgName: 'Acme', plan: 'Monthly' })
			);
		});

		// Once staff approve, `ManualApprovalGate` falls through and the payment
		// gate allows: Subscribe returns with no code of its own. This is the
		// post-approval half of the journey, asserted rather than assumed.
		it('hands Subscribe back once the application is approved', async () => {
			mockEligibility({ allowed: true, next_step: 'proceed_to_payment', plan_id: 'p-1' });
			renderCard({ tier: approvalTier() });

			expect(await screen.findByRole('button', { name: /subscribe/i })).toBeEnabled();
			expect(
				screen.queryByRole('button', {
					name: m['membershipPlans.applyCtaAria']({ plan: 'Monthly' })
				})
			).toBeNull();
		});

		// While staff decide there is nothing to press: an Apply button here would
		// mint a duplicate row against a pending application.
		it('shows a wait state, not a second application, while approval is pending', async () => {
			mockEligibility({
				allowed: false,
				reason_code: 'requires_approval',
				next_step: 'wait_for_approval',
				application_id: 'app-1'
			});
			renderCard({ tier: approvalTier() });

			// The wait sentence lives in the requirement list (#1159), once.
			await waitFor(() => {
				expect(requirementsList()).toHaveTextContent(m['membershipEligibility.wait.approval']());
			});
			expect(
				screen.queryByRole('button', {
					name: m['membershipPlans.applyCtaAria']({ plan: 'Monthly' })
				})
			).toBeNull();
			expect(screen.getByRole('button', { name: /application pending/i })).toBeDisabled();
		});

		// A refusal about the PLAN rather than about the viewer: the plan card
		// already models sold-out, paused and offline itself, and a Stripe-less org
		// is not something the member can fill in a form to fix.
		it('does not read a payment-readiness refusal as a gate', async () => {
			mockEligibility({ allowed: false, reason_code: 'org_not_stripe_connected' });
			renderCard({ tier: gatedPaidTier() });

			expect(await screen.findByRole('button', { name: /subscribe/i })).toBeEnabled();
		});
	});

	// An ungated tier is exactly as it was: no verdict is asked for on its plans'
	// behalf, and nothing about the CTA changes.
	it('asks no plan-level question about an ungated tier', async () => {
		renderCard({
			tier: makeTier({ is_free: false, plans: [makePlan({ id: 'p-1' })] })
		});

		expect(await screen.findByRole('button', { name: /subscribe/i })).toBeEnabled();
		expect(vi.mocked(memembershipapplicationsGetJoinEligibility)).not.toHaveBeenCalledWith(
			expect.objectContaining({ query: expect.objectContaining({ plan_id: 'p-1' }) })
		);
	});

	// #740. Which plan to ASK about and which plan's CTA to WITHDRAW are two
	// different questions, and conflating them is what made the reported bug
	// possible: a tier selling only an offline plan has no Subscribe to withdraw,
	// so it asked nothing — and then had no verdict with which to report the
	// viewer's own state either.
	describe('the plan the verdict is asked about', () => {
		const offlineOnlyTier = () =>
			makeTier({
				is_free: false,
				questionnaire_id: 'q-42',
				plans: [makePlan({ id: 'p-off', payment_method: 'offline' })]
			});

		it('asks about an offline plan when the tier sells nothing else', async () => {
			mockEligibility({
				allowed: false,
				reason_code: 'membership_questionnaire_pending',
				next_step: 'wait_for_questionnaire_evaluation'
			});
			renderCard({ tier: offlineOnlyTier() });

			await waitFor(() => {
				expect(vi.mocked(memembershipapplicationsGetJoinEligibility)).toHaveBeenCalledWith(
					expect.objectContaining({ query: { tier_id: 't-gold', plan_id: 'p-off' } })
				);
			});
		});

		// The withdrawal half is unchanged, and cheaply so: whenever a subscribable
		// plan exists it is still the one asked about, so no existing tier's
		// question — or cache key — moves.
		it('prefers a subscribable plan over an offline one', async () => {
			renderCard({
				tier: makeTier({
					is_free: false,
					questionnaire_id: 'q-42',
					plans: [
						makePlan({ id: 'p-off', name: 'Offline', price: '5.00', payment_method: 'offline' }),
						makePlan({ id: 'p-on', name: 'Monthly', price: '10.00' })
					]
				})
			});

			await waitFor(() => {
				expect(vi.mocked(memembershipapplicationsGetJoinEligibility)).toHaveBeenCalledWith(
					expect.objectContaining({ query: { tier_id: 't-gold', plan_id: 'p-on' } })
				);
			});
			expect(vi.mocked(memembershipapplicationsGetJoinEligibility)).not.toHaveBeenCalledWith(
				expect.objectContaining({ query: expect.objectContaining({ plan_id: 'p-off' }) })
			);
		});

		// Gate #6 only short-circuits a tier that HAS an active plan, so a tier
		// with none is answerable tier-only — and asking is the only way its
		// requirement lines can report anything.
		it('asks a tier-only question when the tier sells nothing at all', async () => {
			renderCard({ tier: makeTier({ questionnaire_id: 'q-42', plans: [] }) });

			await waitFor(() => {
				expect(vi.mocked(memembershipapplicationsGetJoinEligibility)).toHaveBeenCalledWith(
					expect.objectContaining({ query: { tier_id: 't-gold' } })
				);
			});
		});

		// An offline plan is joinable now, so it follows the tier's gate like any
		// other plan: a viewer still behind the questionnaire gets the gated note,
		// not a Join button that /subscribe would refuse.
		it('gates the offline plan card like any other plan', async () => {
			mockEligibility({
				allowed: false,
				reason_code: 'membership_questionnaire_pending',
				next_step: 'wait_for_questionnaire_evaluation'
			});
			renderCard({ tier: offlineOnlyTier() });

			expect(
				await screen.findByText(m['membershipPlans.gatedJoinHelper'](), { exact: false })
			).toBeInTheDocument();
			expect(screen.queryByRole('button', { name: m['membershipPlans.joinCta']() })).toBeNull();
		});
	});

	// #740, the half the reporter actually saw: the requirement list stated a fact
	// about the TIER, so it read "required" whether the viewer had never started,
	// was awaiting review, or had passed.
	describe('the requirement lines', () => {
		const questionnaireTier = () =>
			makeTier({
				is_free: false,
				questionnaire_id: 'q-42',
				plans: [makePlan({ id: 'p-off', payment_method: 'offline' })]
			});

		const questionnaireLink = () =>
			screen.queryByRole('link', {
				name: m['membershipTiers.questionnaireLinkAria']({ tier: 'Gold' })
			});

		it('states the rule, with the link, for a viewer who has not started', async () => {
			mockEligibility({
				allowed: false,
				reason_code: 'membership_questionnaire_missing',
				next_step: 'submit_questionnaire',
				questionnaire_id: 'q-42'
			});
			renderCard({ tier: questionnaireTier() });

			await waitFor(() => {
				expect(vi.mocked(memembershipapplicationsGetJoinEligibility)).toHaveBeenCalled();
			});
			expect(screen.getByText(m['membershipTiers.questionnaireRequired']())).toBeInTheDocument();
			expect(questionnaireLink()).toBeInTheDocument();
		});

		// The bug itself. Nothing to open, so the link goes with the copy that
		// offered it.
		it('reports a submission under review instead of asking for one', async () => {
			mockEligibility({
				allowed: false,
				reason_code: 'membership_questionnaire_pending',
				next_step: 'wait_for_questionnaire_evaluation'
			});
			renderCard({ tier: questionnaireTier() });

			expect(
				await screen.findByText(m['membershipEligibility.wait.questionnaire_evaluation']())
			).toBeInTheDocument();
			expect(screen.queryByText(m['membershipTiers.questionnaireRequired']())).toBeNull();
			expect(questionnaireLink()).toBeNull();
		});

		it('reports a retake cooldown', async () => {
			mockEligibility({
				allowed: false,
				reason_code: 'membership_questionnaire_retake_cooldown',
				next_step: 'wait_to_retake_questionnaire',
				retry_on: '2026-08-01T00:00:00Z'
			});
			renderCard({ tier: questionnaireTier() });

			expect(
				await screen.findByText(
					m['membershipEligibility.reason.membership_questionnaire_retake_cooldown']()
				)
			).toBeInTheDocument();
			expect(screen.queryByText(m['membershipTiers.questionnaireRequired']())).toBeNull();
		});

		it('says so once the viewer has cleared the questionnaire', async () => {
			mockEligibility({ allowed: true, next_step: 'proceed_to_payment' });
			renderCard({ tier: questionnaireTier() });

			expect(
				await screen.findByText(m['membershipTiers.questionnaireCleared']())
			).toBeInTheDocument();
			expect(questionnaireLink()).toBeNull();
		});

		const approvalTier = () =>
			makeTier({
				is_free: false,
				requires_approval: true,
				plans: [makePlan({ id: 'p-off', payment_method: 'offline' })]
			});

		it('reports an application with the organization, and its approval', async () => {
			mockEligibility({
				allowed: false,
				reason_code: 'requires_approval',
				next_step: 'wait_for_approval',
				application_id: 'app-1'
			});
			const { unmount } = renderCard({ tier: approvalTier() });

			expect(
				await screen.findByText(m['membershipEligibility.wait.approval']())
			).toBeInTheDocument();
			expect(screen.queryByText(m['membershipTiers.requiresApproval']())).toBeNull();
			unmount();

			queryClient.clear();
			mockEligibility({ allowed: true, next_step: 'proceed_to_payment' });
			renderCard({ tier: approvalTier() });

			expect(await screen.findByText(m['membershipTiers.approvalCleared']())).toBeInTheDocument();
		});

		// The fallback that keeps the lines honest for everybody who never asks —
		// guests, owners, staff, and every viewer before the verdict lands.
		it('keeps the tier’s own wording when there is no verdict', async () => {
			renderCard({
				tier: makeTier({ questionnaire_id: 'q-42', requires_approval: true }),
				isAuthenticated: false
			});

			expect(screen.getByText(m['membershipTiers.questionnaireRequired']())).toBeInTheDocument();
			expect(screen.getByText(m['membershipTiers.requiresApproval']())).toBeInTheDocument();
			expect(questionnaireLink()).toBeInTheDocument();
			await waitFor(() => {
				expect(vi.mocked(memembershipapplicationsGetJoinEligibility)).not.toHaveBeenCalled();
			});
		});

		// A refusal about something else entirely: the CTA carries that reason, and
		// the requirement lines must not claim the gate was cleared.
		it('states the rules for a refusal that is about neither of them', async () => {
			mockEligibility({ allowed: false, reason_code: 'blacklisted' });
			renderCard({
				tier: makeTier({
					questionnaire_id: 'q-42',
					requires_approval: true,
					plans: [makePlan({ id: 'p-off', payment_method: 'offline' })]
				})
			});

			await waitFor(() => {
				expect(vi.mocked(memembershipapplicationsGetJoinEligibility)).toHaveBeenCalled();
			});
			expect(screen.getByText(m['membershipTiers.questionnaireRequired']())).toBeInTheDocument();
			expect(screen.getByText(m['membershipTiers.requiresApproval']())).toBeInTheDocument();
		});

		// #1159. The card states a verdict sentence in exactly ONE place. Plan cards
		// keep a generic helper and point at wherever the sentence lives.
		const twoOnlinePlans = (extra: Partial<PublicMembershipTierSchema> = {}) =>
			makeTier({
				is_free: false,
				plans: [
					makePlan({ id: 'p-1', name: 'Monthly' }),
					makePlan({ id: 'p-2', name: 'Yearly', price: '100.00', period_unit: 'year' })
				],
				...extra
			});

		// Every plan note, i.e. every `note` that carries the gated helper.
		const planNotes = () =>
			screen
				.queryAllByRole('note')
				.filter((n) => n.textContent?.includes(m['membershipPlans.gatedSubscribeHelper']()));

		it('says a questionnaire refusal once, in the requirement list', async () => {
			mockEligibility({ allowed: false, reason_code: 'membership_questionnaire_failed' });
			renderCard({ tier: twoOnlinePlans({ questionnaire_id: 'q-42' }) });

			const sentence = m['membershipEligibility.reason.membership_questionnaire_failed']();
			await waitFor(() => expect(planNotes()).toHaveLength(2));
			expect(screen.getAllByText(sentence, { exact: false })).toHaveLength(1);
			expect(within(requirementsList()).getByText(sentence)).toBeInTheDocument();
			for (const note of planNotes()) {
				expect(note).not.toHaveTextContent(sentence);
				expect(note).toHaveAttribute('aria-describedby', requirementsList().id);
			}
		});

		it('says a pending approval once, in the requirement list', async () => {
			mockEligibility({
				allowed: false,
				reason_code: 'requires_approval',
				next_step: 'wait_for_approval',
				application_id: 'app-1'
			});
			renderCard({ tier: twoOnlinePlans({ requires_approval: true }) });

			const sentence = m['membershipEligibility.wait.approval']();
			await waitFor(() => expect(planNotes()).toHaveLength(2));
			expect(screen.getAllByText(sentence, { exact: false })).toHaveLength(1);
			expect(within(requirementsList()).getByText(sentence)).toBeInTheDocument();
		});

		// A refusal the requirement lines do not speak about: still exactly once,
		// with every plan note pointing at the element that holds it.
		it('says an unrelated refusal once, and every plan note points at it', async () => {
			mockEligibility({ allowed: false, reason_code: 'blacklisted' });
			renderCard({ tier: twoOnlinePlans({ questionnaire_id: 'q-42' }) });

			const sentence = m['membershipEligibility.reason.blacklisted']();
			await waitFor(() => expect(planNotes()).toHaveLength(2));
			const holders = screen.getAllByText(sentence, { exact: false });
			expect(holders).toHaveLength(1);
			const holder = holders[0].closest('[id]') as HTMLElement;
			expect(holder).not.toBeNull();
			for (const note of planNotes()) {
				expect(note).not.toHaveTextContent(sentence);
				expect(note).toHaveAttribute('aria-describedby', holder.id);
			}
		});

		// The state has to reach a screen-reader user who is not looking at the
		// card when it changes: the list is server-rendered and the verdict lands
		// over it later, with no focus move to announce it (WCAG 4.1.3).
		it('announces the change politely', () => {
			renderCard({ tier: questionnaireTier() });

			expect(requirementsList()).toHaveAttribute('aria-live', 'polite');
		});
	});

	describe('how joining works (#1437)', () => {
		function stepItems(): string[] {
			const list = screen.getByRole('list', { name: m['membershipFlow.stepsHeading']() });
			return within(list)
				.getAllByRole('listitem')
				.map((li) => li.textContent?.trim() ?? '');
		}

		it.each([
			['free, no approval', {}, 'membershipFlow.stepJoin'],
			['approval', { requires_approval: true }, 'membershipFlow.stepReview'],
			['paid', { plans: [makePlan()], is_free: false }, 'membershipFlow.stepPay'],
			[
				'paid with approval',
				{ requires_approval: true, plans: [makePlan()], is_free: false },
				'membershipFlow.stepReviewThenPay'
			]
		] as const)(
			'lists three steps ending in the outcome for a questionnaire tier (%s)',
			(_n, o, key) => {
				renderCard({ tier: makeTier({ questionnaire_id: 'q-1', ...o }) });

				const items = stepItems();
				expect(items).toHaveLength(3);
				expect(items[2]).toBe(m[key]());
			}
		);

		it("lists two steps, ending in the questionnaire approval, for the org's only joinable tier", () => {
			renderCard({ tier: makeTier({ questionnaire_id: 'q-1' }), listedTierCount: 1 });

			const items = stepItems();
			expect(items).toEqual([
				m['membershipFlow.stepQuestionnaire'](),
				m['membershipFlow.stepJoinOnApproval']()
			]);
		});

		it('keeps three steps when the org lists two tiers', () => {
			renderCard({ tier: makeTier({ questionnaire_id: 'q-1' }), listedTierCount: 2 });

			expect(stepItems()).toHaveLength(3);
		});

		it('keeps three steps when approval is required even for a single tier', () => {
			renderCard({
				tier: makeTier({ questionnaire_id: 'q-1', requires_approval: true }),
				listedTierCount: 1
			});

			expect(stepItems()).toHaveLength(3);
		});

		it('renders no steps list for a tier without a questionnaire', () => {
			renderCard({ tier: makeTier({ requires_approval: true }) });

			expect(screen.queryByText(m['membershipFlow.stepsHeading']())).toBeNull();
		});
	});
});
