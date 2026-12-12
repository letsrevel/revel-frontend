import { render, screen, waitFor, within } from '@testing-library/svelte';
import { userEvent } from '@testing-library/user-event';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { QueryClient } from '@tanstack/svelte-query';
import MembershipCta from './MembershipCta.svelte';
import QueryClientTestWrapper from '$lib/test-utils/QueryClientTestWrapper.svelte';
import {
	memembershipapplicationsApply,
	memembershipapplicationsGetJoinEligibility
} from '$lib/api/generated/sdk.gen';
import type { MembershipEligibilitySchema } from '$lib/api/generated/types.gen';
import * as m from '$lib/paraglide/messages.js';
import { invalidateAll } from '$app/navigation';

vi.mock('$lib/api/generated/sdk.gen', () => ({
	memembershipapplicationsGetJoinEligibility: vi.fn(),
	memembershipapplicationsApply: vi.fn()
}));

const pageUrl = vi.hoisted(() => ({ search: '' }));
vi.mock('$app/state', () => ({
	page: {
		get url() {
			return new URL(`http://localhost/org/acme/membership${pageUrl.search}`);
		}
	}
}));

vi.mock('$lib/stores/auth.svelte', () => ({
	authStore: { accessToken: 'test-token' }
}));

// ApplyDialog (rendered by the CTA) invalidates the page data on success.
vi.mock('$app/navigation', () => ({
	invalidateAll: vi.fn()
}));

function makeEligibility(
	overrides: Partial<MembershipEligibilitySchema> = {}
): MembershipEligibilitySchema {
	return {
		allowed: true,
		organization_id: 'org-1',
		tier_id: null,
		plan_id: null,
		reason: null,
		reason_code: null,
		next_step: null,
		questionnaire_id: null,
		application_id: null,
		retry_on: null,
		...overrides
	};
}

function mockEligibility(eligibility: MembershipEligibilitySchema) {
	vi.mocked(memembershipapplicationsGetJoinEligibility).mockResolvedValue({
		data: eligibility,
		error: undefined,
		response: { ok: true } as unknown as Response
	} as unknown as Awaited<ReturnType<typeof memembershipapplicationsGetJoinEligibility>>);
}

// hey-api resolves rather than throws, so a failure is an error payload — the
// same shape the queryFn turns into a rejection.
function mockEligibilityFailure() {
	vi.mocked(memembershipapplicationsGetJoinEligibility).mockResolvedValue({
		data: undefined,
		error: { detail: 'boom' },
		response: { ok: false, status: 500 } as unknown as Response
	} as unknown as Awaited<ReturnType<typeof memembershipapplicationsGetJoinEligibility>>);
}

describe('MembershipCta', () => {
	let queryClient: QueryClient;

	beforeEach(() => {
		vi.clearAllMocks();
		pageUrl.search = '';
		queryClient = new QueryClient({
			defaultOptions: { queries: { retry: false }, mutations: { retry: false } }
		});
		// bits-ui's scroll lock restores `document.body` on a ~24ms timer after a
		// dialog unmounts, so a dialog opened by the previous test can still be
		// blocking pointer events on this one's buttons.
		document.body.style.pointerEvents = '';
	});

	function renderCta(props: Record<string, unknown> = {}) {
		return render(QueryClientTestWrapper, {
			props: {
				client: queryClient,
				component: MembershipCta,
				componentProps: {
					organizationSlug: 'acme',
					organizationName: 'Acme',
					isAuthenticated: true,
					...props
				}
			}
		});
	}

	/**
	 * The tier-grid usage (#720): the CTA asks about ONE tier and can act on it.
	 * Summary mode — `renderCta` above, no `tierId` — deliberately cannot: applying
	 * without a tier is the tier-less application this issue exists to remove, so
	 * there every actionable verdict becomes a link to the tier page instead.
	 */
	function renderTierCta(props: Record<string, unknown> = {}) {
		return renderCta({ tierId: 'tier-gold', tierName: 'Gold', ...props });
	}

	it('offers a tier-named join button when the verdict allows joining', async () => {
		mockEligibility(makeEligibility({ allowed: true }));
		renderTierCta();

		// Named with the tier, not a bare "Join": a screen-reader user hears these
		// out of context, and N identical buttons would be indistinguishable.
		expect(await screen.findByRole('button', { name: 'Join Gold' })).toBeInTheDocument();
		expect(screen.queryByRole('button', { name: /join acme/i })).toBeNull();
	});

	it('asks the backend about that specific tier', async () => {
		mockEligibility(makeEligibility({ allowed: true }));
		renderTierCta();

		await screen.findByRole('button', { name: 'Join Gold' });
		expect(vi.mocked(memembershipapplicationsGetJoinEligibility)).toHaveBeenCalledWith(
			expect.objectContaining({ query: { tier_id: 'tier-gold' } })
		);
	});

	// Summary mode has no tier to apply to, so an allowed verdict is not a Join
	// button — it is the pointer at the page where a tier can be chosen.
	it('links to the tier page instead of applying when it has no tier', async () => {
		mockEligibility(makeEligibility({ allowed: true }));
		renderCta();

		const link = await screen.findByRole('link', {
			name: m['membershipPlans.viewMembership']()
		});
		expect(link).toHaveAttribute('href', '/org/acme/membership');
		expect(screen.queryByRole('button', { name: /join/i })).toBeNull();
	});

	// BE #831: a tier can be gated AND paid, and this step is the positive end of
	// that chain — the gates are satisfied and only the charge is left.
	it('points at the plans on screen for a proceed_to_payment verdict', async () => {
		mockEligibility(makeEligibility({ allowed: false, next_step: 'proceed_to_payment' }));
		renderTierCta({ plansInline: true });

		expect(await screen.findByRole('note')).toHaveTextContent(
			m['membershipEligibility.choosePlan']()
		);
		expect(screen.queryByRole('button', { name: /join/i })).toBeNull();
	});

	it('links to the tier page for proceed_to_payment when the plans are elsewhere', async () => {
		mockEligibility(makeEligibility({ allowed: false, next_step: 'proceed_to_payment' }));
		renderCta();

		expect(
			await screen.findByRole('link', { name: m['membershipPlans.viewMembership']() })
		).toHaveAttribute('href', '/org/acme/membership');
	});

	it('links to the membership questionnaire when one must be submitted first', async () => {
		mockEligibility(
			makeEligibility({
				allowed: false,
				next_step: 'submit_questionnaire',
				questionnaire_id: 'q1',
				reason_code: 'membership_questionnaire_missing'
			})
		);
		renderCta();

		const link = await screen.findByRole('link', { name: /membership questionnaire/i });
		expect(link).toHaveAttribute(
			'href',
			`/org/acme/questionnaire/q1?returnUrl=${encodeURIComponent('/org/acme/membership')}`
		);
	});

	it('appends a safe returnUrl to the questionnaire link', async () => {
		pageUrl.search = `?returnUrl=${encodeURIComponent('/events/acme/gala')}`;
		mockEligibility(
			makeEligibility({
				allowed: false,
				next_step: 'submit_questionnaire',
				questionnaire_id: 'q1',
				reason_code: 'membership_questionnaire_missing'
			})
		);
		renderCta();
		const link = await screen.findByRole('link', { name: /membership questionnaire/i });
		expect(link).toHaveAttribute(
			'href',
			`/org/acme/questionnaire/q1?returnUrl=${encodeURIComponent(
				`/org/acme/membership?returnUrl=${encodeURIComponent('/events/acme/gala')}`
			)}`
		);
	});

	it('drops an unsafe returnUrl from the questionnaire link', async () => {
		pageUrl.search = `?returnUrl=${encodeURIComponent('//evil.com')}`;
		mockEligibility(
			makeEligibility({
				allowed: false,
				next_step: 'submit_questionnaire',
				questionnaire_id: 'q1',
				reason_code: 'membership_questionnaire_missing'
			})
		);
		renderCta();
		const link = await screen.findByRole('link', { name: /membership questionnaire/i });
		expect(link).toHaveAttribute(
			'href',
			`/org/acme/questionnaire/q1?returnUrl=${encodeURIComponent('/org/acme/membership')}`
		);
	});

	it('labels a questionnaire awaiting evaluation differently from a pending application', async () => {
		mockEligibility(
			makeEligibility({ allowed: false, next_step: 'wait_for_questionnaire_evaluation' })
		);
		renderCta();

		expect(
			await screen.findByRole('button', {
				name: m['membershipEligibility.questionnaireUnderReview']()
			})
		).toBeDisabled();
		expect(
			screen.queryByRole('button', { name: m['membershipEligibility.waiting']() })
		).not.toBeInTheDocument();
		// No application exists yet, so the hub would list nothing: no tracking link.
		expect(
			screen.queryByRole('link', { name: m['membershipEligibility.trackApplication']() })
		).not.toBeInTheDocument();
	});

	it('labels an accepted application awaiting offline payment and links to the payment details', async () => {
		mockEligibility(
			makeEligibility({
				allowed: false,
				next_step: 'wait_for_offline_payment',
				reason_code: 'awaiting_offline_payment'
			})
		);
		renderCta();

		expect(
			await screen.findByRole('button', { name: m['memberStatus.awaiting_payment']() })
		).toBeDisabled();
		expect(
			screen.getByRole('link', { name: m['membershipEligibility.seePaymentDetails']() })
		).toHaveAttribute('href', '/account/memberships');
		expect(
			screen.queryByRole('link', { name: m['membershipEligibility.trackApplication']() })
		).toBeNull();
	});

	it('shows a disabled pending state and a way to track the application while waiting', async () => {
		mockEligibility(
			makeEligibility({
				allowed: false,
				next_step: 'wait_for_approval',
				reason_code: 'requires_approval'
			})
		);
		renderCta();

		expect(await screen.findByRole('button', { name: /application pending/i })).toBeDisabled();
		expect(screen.getByRole('link', { name: /track your application/i })).toHaveAttribute(
			'href',
			'/account/memberships'
		);
	});

	// Since BE #786-788 a pending tier-less application comes back allowed with an
	// explicit wait_for_approval. Keying the CTA off `allowed` alone would put a
	// Join button here while /account/memberships shows the same application under
	// review — the contradiction smoke item 12 caught.
	it('shows the pending state for an allowed verdict that is waiting for approval', async () => {
		mockEligibility(
			makeEligibility({
				allowed: true,
				next_step: 'wait_for_approval',
				reason_code: 'requires_approval',
				application_id: 'app-1',
				reason: 'Membership requests are approved by the organization.'
			})
		);
		renderCta();

		expect(await screen.findByRole('button', { name: /application pending/i })).toBeDisabled();
		expect(screen.getByRole('link', { name: /track your application/i })).toHaveAttribute(
			'href',
			'/account/memberships'
		);
		expect(screen.queryByRole('button', { name: /join acme/i })).not.toBeInTheDocument();
	});

	// The mirror shape: approval-gated org, no application on file. `requires_approval`
	// is policy context here, not a blocker — the user must still be able to apply.
	it('still offers join when approval is required but no application exists yet', async () => {
		mockEligibility(makeEligibility({ allowed: true, reason_code: 'requires_approval' }));
		renderTierCta();

		expect(
			await screen.findByRole('button', {
				name: m['membershipFlow.applyToJoinTier']({ tier: 'Gold' })
			})
		).toBeInTheDocument();
	});

	it('counts down to the retake date when the questionnaire is on cooldown', async () => {
		mockEligibility(
			makeEligibility({
				allowed: false,
				next_step: 'wait_to_retake_questionnaire',
				reason_code: 'membership_questionnaire_retake_cooldown',
				retry_on: '2026-09-01T10:00:00Z'
			})
		);
		renderCta();

		expect(await screen.findByRole('button', { name: /membership questionnaire/i })).toBeDisabled();
		expect(screen.getByText(/available/i)).toBeInTheDocument();
	});

	it('explains a non-actionable verdict in a note instead of offering a button', async () => {
		mockEligibility(
			makeEligibility({ allowed: false, reason_code: 'membership_paused', next_step: null })
		);
		renderCta();

		expect(await screen.findByRole('note')).toHaveTextContent(
			/your membership is currently paused/i
		);
		expect(screen.queryByRole('button', { name: /join acme/i })).toBeNull();
	});

	// BE #812, the exact verdict `MembershipQuestionnaireGate._handle_rejected`
	// emits at the attempts cap: refused, no next_step, `questionnaire_id` still
	// attached. That last field is the trap — before the dedicated code this same
	// member got `submit_questionnaire` and a live link into a questionnaire whose
	// submit endpoint would 400 them. Nothing here may be clickable.
	it('states the attempts cap and offers no way back into the questionnaire', async () => {
		mockEligibility(
			makeEligibility({
				allowed: false,
				next_step: null,
				reason_code: 'membership_questionnaire_attempts_exhausted',
				questionnaire_id: 'q1',
				reason: 'You have reached the maximum number of attempts.'
			})
		);
		const { container } = renderCta();

		expect(await screen.findByRole('note')).toHaveTextContent(/all your attempts/i);
		// Not just "no join button": no actionable control of any kind. The
		// questionnaire CTA is a link, so a role-scoped assertion would miss it.
		expect(container.querySelectorAll('button')).toHaveLength(0);
		expect(container.querySelectorAll('a')).toHaveLength(0);
		expect(screen.queryByRole('button', { name: /join acme/i })).toBeNull();
		expect(screen.queryByRole('button', { name: /re-apply/i })).toBeNull();
	});

	// The terminal note replaces the skeleton in the same slot, and the error
	// branch sits in a sibling live region — a verdict that resolves must not
	// leave either of them on screen.
	it('composes with the loading and error branches', async () => {
		mockEligibility(
			makeEligibility({
				allowed: false,
				reason_code: 'membership_questionnaire_attempts_exhausted'
			})
		);
		const { container } = renderCta();

		await screen.findByRole('note');
		expect(container.querySelector('.animate-pulse')).toBeNull();
		expect(screen.queryByText(/couldn't load your join options/i)).toBeNull();
	});

	// The return URL is the tier grid, not the org landing page: the round trip
	// exists so the visitor can press Join on a tier, so it has to come back to
	// where that button is.
	it('sends a guest on a tier card to login and back to the tier grid', () => {
		renderTierCta({ isAuthenticated: false });

		const link = screen.getByRole('link', { name: 'Join Gold' });
		expect(link).toHaveAttribute('href', '/login?returnUrl=%2Forg%2Facme%2Fmembership');
		expect(vi.mocked(memembershipapplicationsGetJoinEligibility)).not.toHaveBeenCalled();
	});

	// The grid is public, so a guest gets to see what they would be joining before
	// being asked for an account.
	it('sends a guest on the org page to the tier grid rather than to login', () => {
		renderCta({ isAuthenticated: false });

		const link = screen.getByRole('link', { name: /join acme/i });
		expect(link).toHaveAttribute('href', '/org/acme/membership');
		expect(vi.mocked(memembershipapplicationsGetJoinEligibility)).not.toHaveBeenCalled();
	});

	it('shows the owner badge without ever asking for eligibility', async () => {
		renderCta({ isOwner: true });

		expect(screen.getByRole('status')).toHaveTextContent(/owner/i);
		// Give the query a tick to fire if the guard were missing.
		await waitFor(() => {
			expect(vi.mocked(memembershipapplicationsGetJoinEligibility)).not.toHaveBeenCalled();
		});
		expect(screen.queryByRole('button', { name: /join acme/i })).toBeNull();
	});

	it('lets a non-member staff viewer join a tier like anyone else', async () => {
		mockEligibility(makeEligibility({ allowed: true }));
		renderTierCta({ isStaff: true });

		expect(await screen.findByRole('button', { name: 'Join Gold' })).toBeInTheDocument();
		expect(vi.mocked(memembershipapplicationsGetJoinEligibility)).toHaveBeenCalled();
		expect(screen.queryByText(/staff/i)).toBeNull();
	});

	it('shows member standing to a member staff viewer in tier mode, with no Join', () => {
		renderTierCta({ isStaff: true, isMember: true, membershipStatus: 'active' });

		expect(screen.queryByRole('button', { name: /join/i })).toBeNull();
		expect(screen.getByRole('status')).toHaveTextContent(/member/i);
		expect(vi.mocked(memembershipapplicationsGetJoinEligibility)).not.toHaveBeenCalled();
	});

	it('shows no Join to the owner in tier mode', () => {
		renderTierCta({ isOwner: true, isStaff: true });

		expect(screen.queryByRole('button', { name: /join/i })).toBeNull();
		expect(screen.getByRole('status')).toHaveTextContent(/owner/i);
		expect(vi.mocked(memembershipapplicationsGetJoinEligibility)).not.toHaveBeenCalled();
	});

	it('shows the staff badge without asking for eligibility', () => {
		renderCta({ isStaff: true });

		expect(screen.getByRole('status')).toHaveTextContent(/staff/i);
		expect(vi.mocked(memembershipapplicationsGetJoinEligibility)).not.toHaveBeenCalled();
	});

	it('shows member standing, not Staff, when the viewer is both staff and member', () => {
		renderCta({ isStaff: true, isMember: true, membershipStatus: 'active' });

		const badge = screen.getByRole('status');
		expect(badge).not.toHaveTextContent(/staff/i);
		expect(badge).toHaveTextContent(/member/i);
	});

	it('shows the owner badge when the viewer is owner, staff and member', () => {
		renderCta({ isOwner: true, isStaff: true, isMember: true });

		expect(screen.getByRole('status')).toHaveTextContent(/owner/i);
	});

	it('shows the member badge with status and tier from the server props', () => {
		renderCta({
			isMember: true,
			membershipStatus: 'active',
			membershipTier: { id: 'tier-1', name: 'Gold' }
		});

		const badge = screen.getByRole('status');
		expect(badge).toHaveTextContent('Active');
		expect(badge).toHaveTextContent('Gold');
		expect(vi.mocked(memembershipapplicationsGetJoinEligibility)).not.toHaveBeenCalled();
	});

	// The eligibility verdict can say "already a member" when the server props
	// were rendered before the membership existed; the badge must degrade to the
	// plain "Member" pill rather than crash on the missing tier.
	it('falls back to a plain member badge when eligibility reports membership', async () => {
		mockEligibility(makeEligibility({ allowed: true, next_step: 'already_member' }));
		renderCta();

		expect(await screen.findByRole('status')).toHaveTextContent(/member/i);
	});

	// The CTA slot must never be an empty hole: `queryEnabled` needs a token, which
	// is absent through SSR and the client auth bootstrap, so "in flight" is the
	// state an authenticated first paint actually starts in.
	it('holds the slot with a decorative placeholder while the verdict is still loading', () => {
		vi.mocked(memembershipapplicationsGetJoinEligibility).mockReturnValue(
			new Promise(() => {
				/* never settles: the verdict stays in flight */
			}) as unknown as ReturnType<typeof memembershipapplicationsGetJoinEligibility>
		);
		const { container } = renderCta();

		const placeholder = container.querySelector('.animate-pulse');
		expect(placeholder).not.toBeNull();
		// Decorative only — it must not be announced as content.
		expect(placeholder).toHaveAttribute('aria-hidden', 'true');
		// Still nothing actionable: the verdict has not decided anything yet.
		expect(container.querySelector('button')).toBeNull();
		expect(container.querySelector('a')).toBeNull();
	});

	// `retry: false` means a failed verdict never self-heals; without a visible
	// error the join CTA would just be gone.
	it('explains a failed verdict instead of dropping the CTA silently', async () => {
		mockEligibilityFailure();
		renderCta();

		expect(await screen.findByText(/couldn't load your join options/i)).toBeInTheDocument();
		expect(screen.getByRole('button', { name: /try again/i })).toBeInTheDocument();
	});

	// The message has to reach a screen reader: it replaces the placeholder without
	// moving focus, so it must sit in a live region that already existed while the
	// verdict was in flight — a region injected together with its first message is
	// not observed by assistive tech and stays silent.
	it('announces the failure from a live region that was mounted before it spoke', async () => {
		mockEligibilityFailure();
		const { container } = renderCta();

		// Present from first paint, before there is anything to announce.
		expect(container.querySelector('[aria-live="polite"]')).not.toBeNull();

		const message = await screen.findByText(/couldn't load your join options/i);
		expect(message.closest('[aria-live="polite"]')).not.toBeNull();
	});

	it('recovers the join button when the retry succeeds', async () => {
		const user = userEvent.setup();
		mockEligibilityFailure();
		renderTierCta();

		const retry = await screen.findByRole('button', { name: /try again/i });
		expect(vi.mocked(memembershipapplicationsGetJoinEligibility)).toHaveBeenCalledTimes(1);

		mockEligibility(makeEligibility({ allowed: true }));
		await user.click(retry);

		expect(await screen.findByRole('button', { name: 'Join Gold' })).toBeInTheDocument();
		expect(vi.mocked(memembershipapplicationsGetJoinEligibility)).toHaveBeenCalledTimes(2);
		expect(screen.queryByText(/couldn't load your join options/i)).toBeNull();
	});

	it('opens the apply dialog from the join button', async () => {
		const user = userEvent.setup();
		mockEligibility(makeEligibility({ allowed: true }));
		renderTierCta();

		await user.click(await screen.findByRole('button', { name: 'Join Gold' }));

		const dialog = await screen.findByRole('dialog');
		expect(dialog).toHaveTextContent('Join Gold');
		expect(vi.mocked(memembershipapplicationsApply)).not.toHaveBeenCalled();
	});

	// A completed application calls `invalidateAll()`; the reloaded page comes
	// back with `isMember` true. The dialog is still showing the outcome, so it
	// must survive the CTA switching to the member badge behind it.
	it('keeps the open apply dialog mounted when the CTA flips to the member badge', async () => {
		const user = userEvent.setup();
		mockEligibility(makeEligibility({ allowed: true }));
		const { rerender } = renderTierCta();

		await user.click(await screen.findByRole('button', { name: 'Join Gold' }));
		expect(await screen.findByRole('dialog')).toHaveTextContent('Join Gold');

		// `rerender` treats a top-level `props` key as its legacy call shape and
		// unwraps one level, so the wrapper's own props are nested under it. The
		// resulting deprecation warning is expected, not a signal.
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
		await rerender({
			props: {
				client: queryClient,
				component: MembershipCta,
				componentProps: {
					organizationSlug: 'acme',
					organizationName: 'Acme',
					isAuthenticated: true,
					tierId: 'tier-gold',
					tierName: 'Gold',
					isMember: true,
					membershipStatus: 'active',
					membershipTier: { id: 'tier-1', name: 'Gold' }
				}
			}
		});
		warn.mockRestore();

		// The chain behind the dialog really did switch to the member badge — queried
		// by text, since the open modal aria-hides everything outside itself.
		expect(screen.getByText('Active')).toBeInTheDocument();
		expect(screen.getAllByText('Gold').length).toBeGreaterThan(0);
		expect(screen.getByRole('dialog')).toHaveTextContent('Join Gold');
	});

	it('opens the apply dialog in re-apply mode when a past application ended', async () => {
		const user = userEvent.setup();
		mockEligibility(makeEligibility({ allowed: false, next_step: 'reapply' }));
		renderTierCta();

		await user.click(await screen.findByRole('button', { name: /re-apply/i }));

		expect(await screen.findByRole('dialog')).toHaveTextContent('Re-apply to Gold');
	});

	// #735, the tier-level half. On a monetized tier a tier-only question is a dead
	// end — gate #6 answers `tier_requires_subscription` with no next_step, and the
	// approval gate below it never runs — so `TierCard` now hands this CTA the
	// representative plan its own plan cards are gated on. What the verdict then
	// names is per-PLAN, and the plan cards (which know the id and the name) carry
	// it; this CTA points at them rather than offering a second, plan-less copy.
	describe('when the tier carries a plan', () => {
		function renderPaidTierCta(props: Record<string, unknown> = {}) {
			return renderTierCta({ planId: 'plan-1', plansInline: true, ...props });
		}

		// The same cache key `TierCard` and its plan cards already observe, so this
		// is one shared request, not a second round trip per tier.
		it('asks the backend about the tier AND the plan', async () => {
			mockEligibility(
				makeEligibility({
					allowed: false,
					next_step: 'submit_application',
					reason_code: 'requires_approval'
				})
			);
			renderPaidTierCta();

			await screen.findByRole('note');
			expect(vi.mocked(memembershipapplicationsGetJoinEligibility)).toHaveBeenCalledWith(
				expect.objectContaining({ query: { tier_id: 'tier-gold', plan_id: 'plan-1' } })
			);
		});

		// The verdict this whole issue is about. Before #735 it fell through to
		// `info` and rendered the org's approval POLICY next to nothing to press.
		it('points at the plan cards when an application is what is missing', async () => {
			mockEligibility(
				makeEligibility({
					allowed: false,
					next_step: 'submit_application',
					reason_code: 'requires_approval'
				})
			);
			renderPaidTierCta();

			expect(await screen.findByRole('note')).toHaveTextContent(
				m['membershipEligibility.applyChoosePlan']()
			);
			// Not a second Join button: it would have no plan to apply with, and the
			// backend refuses a plan-less application on a monetized tier.
			expect(screen.queryByRole('button', { name: /join/i })).toBeNull();
			expect(screen.queryByText(m['membershipEligibility.reason.requires_approval']())).toBeNull();
		});

		it('points at the plan cards for a re-apply too', async () => {
			mockEligibility(
				makeEligibility({
					allowed: false,
					next_step: 'reapply',
					reason_code: 'application_rejected'
				})
			);
			renderPaidTierCta();

			expect(await screen.findByRole('note')).toHaveTextContent(
				m['membershipEligibility.applyChoosePlan']()
			);
			expect(screen.queryByRole('button', { name: /re-apply/i })).toBeNull();
		});

		// Once staff decide, the approval gate falls through and the payment gate
		// allows: the plan cards get their Subscribe back and this says so.
		it('hands the tier back to the plans once the gates clear', async () => {
			mockEligibility(makeEligibility({ allowed: true, next_step: 'proceed_to_payment' }));
			renderPaidTierCta();

			expect(await screen.findByRole('note')).toHaveTextContent(
				m['membershipEligibility.choosePlan']()
			);
		});

		// The waiting half. Nothing to press on any plan card, so the tier CTA is
		// the one place the state and the way to follow it are stated — announced in
		// words, not by a greyed-out control alone.
		it('keeps the pending state and the tracking link while staff decide', async () => {
			mockEligibility(
				makeEligibility({
					allowed: false,
					next_step: 'wait_for_approval',
					reason_code: 'requires_approval',
					application_id: 'app-1'
				})
			);
			renderPaidTierCta();

			expect(await screen.findByRole('button', { name: /application pending/i })).toBeDisabled();
			expect(screen.getByRole('link', { name: /track your application/i })).toHaveAttribute(
				'href',
				'/account/memberships'
			);
		});

		// A questionnaire is not per-plan: `TierCard` renders its link straight off
		// the tier, and the CTA keeps its own. Unchanged by this issue.
		it('still links the questionnaire itself', async () => {
			mockEligibility(
				makeEligibility({
					allowed: false,
					next_step: 'submit_questionnaire',
					reason_code: 'membership_questionnaire_missing',
					questionnaire_id: 'q1'
				})
			);
			renderPaidTierCta();

			expect(
				await screen.findByRole('link', { name: m['membershipEligibility.questionnaireCta']() })
			).toHaveAttribute(
				'href',
				`/org/acme/questionnaire/q1?returnUrl=${encodeURIComponent('/org/acme/membership#tier-tier-gold')}`
			);
		});

		// The deferral is gated on the PLAN, not on the plans merely being on
		// screen: a tier whose plans are all offline renders cards but gets no
		// plan-bearing verdict, and its CTA must keep behaving exactly as before.
		it('keeps its own join button when no plan was named', async () => {
			mockEligibility(makeEligibility({ allowed: true }));
			renderTierCta({ plansInline: true });

			expect(await screen.findByRole('button', { name: 'Join Gold' })).toBeInTheDocument();
		});
	});

	// The cache key carries the tier (#720). Without it the first card's verdict
	// would be served to every other tier on the page — one tier's "you can join"
	// answering for a tier that wants a questionnaire.
	it('keeps per-tier verdicts apart in the cache', async () => {
		vi.mocked(memembershipapplicationsGetJoinEligibility).mockImplementation((async (options: {
			query?: { tier_id?: string };
		}) => ({
			data:
				options.query?.tier_id === 'tier-gold'
					? makeEligibility({ allowed: true })
					: makeEligibility({
							allowed: false,
							next_step: 'submit_questionnaire',
							questionnaire_id: 'q1'
						}),
			error: undefined,
			response: { ok: true } as unknown as Response
		})) as unknown as typeof memembershipapplicationsGetJoinEligibility);

		renderTierCta();
		renderCta({ tierId: 'tier-silver', tierName: 'Silver' });

		expect(await screen.findByRole('button', { name: 'Join Gold' })).toBeInTheDocument();
		expect(
			await screen.findByRole('link', { name: m['membershipEligibility.questionnaireCta']() })
		).toHaveAttribute(
			'href',
			`/org/acme/questionnaire/q1?returnUrl=${encodeURIComponent('/org/acme/membership#tier-tier-silver')}`
		);
	});

	describe('join copy (#1437)', () => {
		it('promises an instant membership under the Join button', async () => {
			mockEligibility(makeEligibility({ allowed: true }));
			renderTierCta();

			expect(await screen.findByRole('button', { name: 'Join Gold' })).toHaveAccessibleDescription(
				m['membershipFlow.instantHelper']()
			);
			expect(screen.queryByText(m['membershipFlow.reviewHelper']())).toBeNull();
		});

		it('offers "Apply to join" described by the review helper when approval is required', async () => {
			mockEligibility(makeEligibility({ allowed: true, reason_code: 'requires_approval' }));
			renderTierCta();

			const button = await screen.findByRole('button', {
				name: m['membershipFlow.applyToJoinTier']({ tier: 'Gold' })
			});
			expect(screen.queryByRole('button', { name: 'Join Gold' })).toBeNull();
			expect(button).toHaveAccessibleDescription(m['membershipFlow.reviewHelper']());
			expect(screen.queryByText(m['membershipFlow.instantHelper']())).toBeNull();
		});
	});
	describe('complete-profile verdict (#1455)', () => {
		const profileVerdict = () =>
			makeEligibility({
				allowed: false,
				reason_code: 'requires_full_profile',
				next_step: 'complete_profile',
				missing_profile_fields: ['pronouns', 'profile_picture']
			});

		it('renders the shared profile step with the missing fields and a way back to the tier', async () => {
			mockEligibility(profileVerdict());
			renderTierCta();

			const step = await screen.findByTestId('membership-profile-step');
			expect(step).toHaveTextContent(m['eligibility.profileField.pronouns']());
			expect(step).toHaveTextContent(m['eligibility.profileField.profile_picture']());
			const link = within(step).getByRole('link');
			const href = link.getAttribute('href') ?? '';
			expect(href).toContain('/account/profile');
			expect(href).toContain('gate=membership_profile');
			const redirect = new URL(href, 'http://localhost').searchParams.get('redirect') ?? '';
			expect(redirect).toContain('/org/acme/membership');
			expect(redirect).toContain('tier-gold');
			expect(screen.queryByRole('button', { name: 'Join Gold' })).toBeNull();
		});

		it('returns to the membership page from the summary mode', async () => {
			mockEligibility(profileVerdict());
			renderCta();

			const link = within(await screen.findByTestId('membership-profile-step')).getByRole('link');
			const redirect =
				new URL(link.getAttribute('href') ?? '', 'http://localhost').searchParams.get('redirect') ??
				'';
			expect(redirect).toBe('/org/acme/membership');
		});
	});

	describe('waiting for the questionnaire evaluation (#1450)', () => {
		const waiting = () =>
			makeEligibility({
				allowed: false,
				reason_code: 'questionnaire_pending_evaluation',
				next_step: 'wait_for_questionnaire_evaluation'
			});
		const calls = () => vi.mocked(memembershipapplicationsGetJoinEligibility).mock.calls.length;

		function setHidden(hidden: boolean) {
			Object.defineProperty(document, 'hidden', { configurable: true, value: hidden });
		}

		beforeEach(() => {
			vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
		});
		afterEach(() => {
			setHidden(false);
			vi.useRealTimers();
		});

		it('refetches the verdict every 10 seconds while it is on screen', async () => {
			mockEligibility(waiting());
			renderTierCta();
			await screen.findByText(m['membershipEligibility.questionnaireUnderReview']());
			const before = calls();

			await vi.advanceTimersByTimeAsync(10_000);
			expect(calls()).toBe(before + 1);
			await vi.advanceTimersByTimeAsync(10_000);
			expect(calls()).toBe(before + 2);
		});

		it('skips the tick while the tab is hidden', async () => {
			mockEligibility(waiting());
			renderTierCta();
			await screen.findByText(m['membershipEligibility.questionnaireUnderReview']());
			const before = calls();

			setHidden(true);
			await vi.advanceTimersByTimeAsync(30_000);
			expect(calls()).toBe(before);

			setHidden(false);
			await vi.advanceTimersByTimeAsync(10_000);
			expect(calls()).toBe(before + 1);
		});

		it('stops after 5 minutes and offers Check again, which restarts the window', async () => {
			mockEligibility(waiting());
			renderTierCta();
			await screen.findByText(m['membershipEligibility.questionnaireUnderReview']());
			expect(
				screen.queryByRole('button', { name: m['membershipEligibility.checkAgain']() })
			).toBeNull();

			await vi.advanceTimersByTimeAsync(5 * 60_000);
			const button = await screen.findByRole('button', {
				name: m['membershipEligibility.checkAgain']()
			});
			const stopped = calls();
			await vi.advanceTimersByTimeAsync(60_000);
			expect(calls()).toBe(stopped);

			// fireEvent-free click: user-event would wait on real timers.
			button.focus();
			button.click();
			await vi.advanceTimersByTimeAsync(0);
			expect(calls()).toBe(stopped + 1);
			// The pressed button stays mounted and focused (WCAG 2.4.3).
			const again = screen.getByRole('button', { name: m['membershipEligibility.checkAgain']() });
			expect(again).toBe(button);
			expect(document.body.contains(again)).toBe(true);
			expect(again).toHaveFocus();
			await vi.advanceTimersByTimeAsync(10_000);
			expect(calls()).toBe(stopped + 2);
		});

		it('does not poll for other waiting states', async () => {
			mockEligibility(
				makeEligibility({
					allowed: false,
					reason_code: 'application_pending',
					next_step: 'wait_for_approval'
				})
			);
			renderTierCta();
			await screen.findByText(m['membershipEligibility.waiting']());
			const before = calls();
			await vi.advanceTimersByTimeAsync(60_000);
			expect(calls()).toBe(before);
		});

		it('refreshes the page data once when the verdict turns member', async () => {
			mockEligibility(waiting());
			renderTierCta();
			await screen.findByText(m['membershipEligibility.questionnaireUnderReview']());
			expect(invalidateAll).not.toHaveBeenCalled();

			mockEligibility(makeEligibility({ allowed: false, next_step: 'already_member' }));
			await vi.advanceTimersByTimeAsync(10_000);
			await waitFor(() => expect(invalidateAll).toHaveBeenCalledTimes(1));
			await vi.advanceTimersByTimeAsync(30_000);
			expect(invalidateAll).toHaveBeenCalledTimes(1);
		});

		it('does not refresh the page data when the first verdict is already member', async () => {
			// A tier card asks also for a member of another tier: a first `member`
			// verdict is not proof that the server-rendered page is stale.
			mockEligibility(makeEligibility({ allowed: false, next_step: 'already_member' }));
			renderTierCta();
			expect(await screen.findByRole('status')).toHaveTextContent(/member/i);
			await queryClient.invalidateQueries({ queryKey: ['org', 'acme', 'join-eligibility'] });
			await vi.advanceTimersByTimeAsync(30_000);
			expect(invalidateAll).not.toHaveBeenCalled();
		});

		it('refreshes again for another organization in the same component', async () => {
			mockEligibility(waiting());
			const view = renderTierCta();
			await screen.findByText(m['membershipEligibility.questionnaireUnderReview']());
			mockEligibility(makeEligibility({ allowed: false, next_step: 'already_member' }));
			await vi.advanceTimersByTimeAsync(10_000);
			await waitFor(() => expect(invalidateAll).toHaveBeenCalledTimes(1));

			mockEligibility(waiting());
			await view.rerender({
				client: queryClient,
				component: MembershipCta,
				componentProps: {
					organizationSlug: 'other',
					organizationName: 'Other',
					isAuthenticated: true,
					tierId: 'tier-gold',
					tierName: 'Gold'
				}
			});
			await screen.findByText(m['membershipEligibility.questionnaireUnderReview']());
			expect(invalidateAll).toHaveBeenCalledTimes(1);
			mockEligibility(makeEligibility({ allowed: false, next_step: 'already_member' }));
			await vi.advanceTimersByTimeAsync(10_000);
			await waitFor(() => expect(invalidateAll).toHaveBeenCalledTimes(2));
		});
	});
});
