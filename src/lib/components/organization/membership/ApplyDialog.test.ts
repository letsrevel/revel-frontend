import { render, screen, waitFor, within } from '@testing-library/svelte';
import { userEvent } from '@testing-library/user-event';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { QueryClient } from '@tanstack/svelte-query';
import ApplyDialog from './ApplyDialog.svelte';
import QueryClientTestWrapper from '$lib/test-utils/QueryClientTestWrapper.svelte';
import { focusSettled } from '$lib/test-utils/focus';
import { memembershipapplicationsApply } from '$lib/api/generated/sdk.gen';
import { invalidateAll } from '$app/navigation';
import type {
	ApplyResponseSchema,
	MembershipApplicationSchema,
	MembershipEligibilitySchema
} from '$lib/api/generated/types.gen';
import * as m from '$lib/paraglide/messages.js';
import {
	MY_MEMBERSHIPS_KEY,
	MY_SUBSCRIPTIONS_KEY,
	myOrgSubscriptionKey
} from '$lib/utils/subscription-cache';

vi.mock('$lib/api/generated/sdk.gen', () => ({
	memembershipapplicationsApply: vi.fn()
}));

vi.mock('$lib/stores/auth.svelte', () => ({
	authStore: { accessToken: 'test-token' }
}));

const pageUrl = vi.hoisted(() => ({ search: '' }));
vi.mock('$app/state', () => ({
	page: {
		get url() {
			return new URL(`http://localhost/org/acme/membership${pageUrl.search}`);
		}
	}
}));

vi.mock('$app/navigation', () => ({
	invalidateAll: vi.fn()
}));

function makeEligibility(
	overrides: Partial<MembershipEligibilitySchema> = {}
): MembershipEligibilitySchema {
	return {
		allowed: false,
		organization_id: 'org-1',
		tier_id: null,
		plan_id: null,
		reason: null,
		reason_code: null,
		next_step: null,
		questionnaire_id: null,
		application_id: 'app-1',
		retry_on: null,
		...overrides
	};
}

function makeResult(
	application: Partial<MembershipApplicationSchema> = {},
	eligibility: Partial<MembershipEligibilitySchema> = {}
): ApplyResponseSchema {
	return {
		application: {
			organization_id: 'org-1',
			tier_id: null,
			plan_id: null,
			subscription_id: null,
			questionnaire_submission_id: null,
			status: 'pending',
			id: 'app-1',
			message: null,
			created_at: '2026-08-01T00:00:00Z',
			updated_at: '2026-08-01T00:00:00Z',
			...application
		},
		eligibility: makeEligibility(eligibility)
	};
}

function mockApplySuccess(result: ApplyResponseSchema) {
	vi.mocked(memembershipapplicationsApply).mockResolvedValue({
		data: result,
		error: undefined,
		response: { ok: true } as unknown as Response
	} as unknown as Awaited<ReturnType<typeof memembershipapplicationsApply>>);
}

function mockApplyError(error: unknown, status = 400) {
	vi.mocked(memembershipapplicationsApply).mockResolvedValue({
		data: undefined,
		error,
		response: { ok: false, status } as unknown as Response
	} as unknown as Awaited<ReturnType<typeof memembershipapplicationsApply>>);
}

describe('ApplyDialog', () => {
	let queryClient: QueryClient;

	beforeEach(() => {
		vi.clearAllMocks();
		pageUrl.search = '';
		queryClient = new QueryClient({
			defaultOptions: { queries: { retry: false }, mutations: { retry: false } }
		});
	});

	/**
	 * bits-ui moves focus onto the dialog itself a beat after mount; keystrokes
	 * typed before that steal lands are dropped on the floor. Wait it out, then
	 * put the caret in the textarea. The second wait is stricter than the shared
	 * gate on purpose: here the steal's landing spot is known (the dialog
	 * container), so we pin it rather than settle for "focus left `<body>`".
	 */
	async function typeMessage(user: ReturnType<typeof userEvent.setup>, text: string) {
		await focusSettled();
		await waitFor(() => expect(screen.getByRole('dialog')).toHaveFocus());
		const textarea = screen.getByLabelText(/message \(optional\)/i);
		await user.click(textarea);
		await user.type(textarea, text);
		return textarea;
	}

	function renderDialog(props: Record<string, unknown> = {}) {
		const onOpenChange = vi.fn();
		const result = render(QueryClientTestWrapper, {
			props: {
				client: queryClient,
				component: ApplyDialog,
				componentProps: {
					open: true,
					onOpenChange,
					organizationSlug: 'acme',
					organizationName: 'Acme',
					mode: 'join',
					...props
				}
			}
		});
		return { ...result, onOpenChange };
	}

	it('titles itself after the organization, per mode', () => {
		const { unmount } = renderDialog();
		expect(screen.getByRole('heading', { name: 'Join Acme' })).toBeInTheDocument();
		unmount();

		renderDialog({ mode: 'reapply' });
		expect(screen.getByRole('heading', { name: 'Re-apply to Acme' })).toBeInTheDocument();
	});

	it('describes the optional message field through its character counter', () => {
		renderDialog();

		const textarea = screen.getByLabelText(/message \(optional\)/i);
		expect(textarea).toHaveAttribute('maxlength', '500');
		const describedBy = textarea.getAttribute('aria-describedby');
		expect(describedBy).toBeTruthy();
		expect(document.getElementById(describedBy as string)).toHaveTextContent('0/500');
	});

	it('counts the characters typed into the message', async () => {
		const user = userEvent.setup();
		renderDialog();

		await typeMessage(user, 'hello');

		expect(screen.getByText('5/500')).toBeInTheDocument();
	});

	it('posts the trimmed message as notes', async () => {
		const user = userEvent.setup();
		mockApplySuccess(makeResult());
		renderDialog();

		await typeMessage(user, '  hello  ');
		await user.click(screen.getByRole('button', { name: /send application/i }));

		await waitFor(() => {
			expect(vi.mocked(memembershipapplicationsApply)).toHaveBeenCalledWith(
				expect.objectContaining({
					path: { slug: 'acme' },
					body: { tier_id: undefined, plan_id: undefined, notes: 'hello' }
				})
			);
		});
	});

	it('omits notes entirely when no message was written', async () => {
		const user = userEvent.setup();
		mockApplySuccess(makeResult());
		renderDialog();

		await user.click(screen.getByRole('button', { name: /send application/i }));

		await waitFor(() => {
			expect(vi.mocked(memembershipapplicationsApply)).toHaveBeenCalledWith(
				expect.objectContaining({
					body: { tier_id: undefined, plan_id: undefined, notes: undefined }
				})
			);
		});
	});

	// The whole point of #720: without `tier_id` the application is tier-less and
	// the backend resolves only the org-wide questionnaire/approval policy, leaving
	// every tier-level override dead configuration.
	it('posts the tier it was opened for', async () => {
		const user = userEvent.setup();
		mockApplySuccess(makeResult());
		renderDialog({ tierId: 'tier-gold', tierName: 'Gold' });

		await user.click(screen.getByRole('button', { name: /send application/i }));

		await waitFor(() => {
			expect(vi.mocked(memembershipapplicationsApply)).toHaveBeenCalledWith(
				expect.objectContaining({
					path: { slug: 'acme' },
					body: { tier_id: 'tier-gold', plan_id: undefined, notes: undefined }
				})
			);
		});
	});

	// #735, and the reason the CTA work above it means anything. BE #831: *"a
	// `plan_id` makes this a paid application"*. Without it, `TierAvailabilityGate`
	// (#6) refuses the application outright on a tier that carries an active plan
	// (`tier_requires_subscription`) and never reaches the approval gate — so the
	// only applications this dialog could create were FREE ones, and manual
	// approval on a monetized tier had no way in.
	describe('applying with a plan', () => {
		it('posts the plan alongside the tier', async () => {
			const user = userEvent.setup();
			mockApplySuccess(makeResult());
			renderDialog({
				tierId: 'tier-gold',
				tierName: 'Gold',
				planId: 'plan-1',
				planName: 'Monthly'
			});

			await user.click(screen.getByRole('button', { name: /send application/i }));

			await waitFor(() => {
				expect(vi.mocked(memembershipapplicationsApply)).toHaveBeenCalledWith(
					expect.objectContaining({
						path: { slug: 'acme' },
						body: { tier_id: 'tier-gold', plan_id: 'plan-1', notes: undefined }
					})
				);
			});
		});

		// The applicant pressed one plan's button among several; the row's `plan` FK
		// comes from that press, so the dialog states which one rather than leaving
		// them to remember.
		it('names the plan it is applying with', () => {
			renderDialog({
				tierId: 'tier-gold',
				tierName: 'Gold',
				planId: 'plan-1',
				planName: 'Monthly'
			});

			expect(
				screen.getByText(m['membershipApply.forPlan']({ orgName: 'Acme', plan: 'Monthly' }))
			).toBeInTheDocument();
		});
	});

	// The tier is what is being joined, so it names the dialog; the org still
	// appears in the description line underneath.
	it('titles itself after the tier when it has one', () => {
		const { unmount } = renderDialog({ tierId: 'tier-gold', tierName: 'Gold' });
		expect(screen.getByRole('heading', { name: 'Join Gold' })).toBeInTheDocument();
		unmount();

		renderDialog({ tierId: 'tier-gold', tierName: 'Gold', mode: 'reapply' });
		expect(screen.getByRole('heading', { name: 'Re-apply to Gold' })).toBeInTheDocument();
	});

	it('celebrates an instantly completed application and refreshes the page data', async () => {
		const user = userEvent.setup();
		const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');
		mockApplySuccess(makeResult({ status: 'completed' }, { allowed: true }));
		renderDialog();

		await user.click(screen.getByRole('button', { name: /send application/i }));

		expect(await screen.findByText("You're in!")).toBeInTheDocument();
		expect(screen.getByText("You're now a member of Acme.")).toBeInTheDocument();
		expect(screen.queryByLabelText(/message \(optional\)/i)).toBeNull();

		await waitFor(() => {
			expect(vi.mocked(invalidateAll)).toHaveBeenCalled();
		});
		expect(invalidateSpy).toHaveBeenCalledWith({
			queryKey: ['org', 'acme', 'join-eligibility']
		});
	});

	describe('returning to the event', () => {
		it.each([
			['pending', makeResult({ status: 'pending' }, { next_step: 'wait_for_approval' })],
			['completed', makeResult({ status: 'completed' }, { allowed: true })]
		])('offers a way back to the event after a %s application', async (_label, outcome) => {
			const user = userEvent.setup();
			pageUrl.search = `?returnUrl=${encodeURIComponent('/events/acme/gala')}`;
			mockApplySuccess(outcome);
			renderDialog();

			await user.click(screen.getByRole('button', { name: /send application/i }));

			const link = await screen.findByRole('link', { name: m['membershipTiers.backToEvent']() });
			expect(link).toHaveAttribute('href', '/events/acme/gala');
		});

		it('does not offer it for a non-event returnUrl or none', async () => {
			const user = userEvent.setup();
			pageUrl.search = `?returnUrl=${encodeURIComponent('/org/acme')}`;
			mockApplySuccess(makeResult({ status: 'completed' }, { allowed: true }));
			renderDialog();

			await user.click(screen.getByRole('button', { name: /send application/i }));

			await screen.findByText("You're in!");
			expect(screen.queryByRole('link', { name: m['membershipTiers.backToEvent']() })).toBeNull();
		});
	});

	it('explains what happens next for a pending application without reloading the page', async () => {
		const user = userEvent.setup();
		const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');
		mockApplySuccess(
			makeResult(
				{ status: 'pending' },
				{ next_step: 'wait_for_approval', reason_code: 'requires_approval' }
			)
		);
		renderDialog();

		await user.click(screen.getByRole('button', { name: /send application/i }));

		expect(await screen.findByText('Application received')).toBeInTheDocument();
		// The wait copy, not the `requires_approval` policy line — this panel is
		// about THIS application, which has just been received.
		expect(
			screen.getByText(/your application is with the organization for review/i)
		).toBeInTheDocument();
		expect(
			screen.queryByText(/membership requests are approved by the organization/i)
		).not.toBeInTheDocument();
		expect(screen.getByRole('link', { name: /track your application/i })).toHaveAttribute(
			'href',
			'/account/memberships'
		);

		expect(invalidateSpy).toHaveBeenCalledWith({
			queryKey: ['org', 'acme', 'join-eligibility']
		});
		expect(vi.mocked(invalidateAll)).not.toHaveBeenCalled();
	});

	// A tier-less application clears every gate, so the verdict comes back
	// allowed with no next_step/reason_code/reason while the row stays PENDING
	// (staff assign the tier on approval). Reading that as a denial told a user
	// whose application had just been accepted that they "can't join right now".
	it('reads a tier-less pending verdict as awaiting approval, not as a denial', async () => {
		const user = userEvent.setup();
		mockApplySuccess(
			makeResult(
				{ status: 'pending' },
				{ allowed: true, next_step: null, reason_code: null, reason: null }
			)
		);
		renderDialog();

		await user.click(screen.getByRole('button', { name: /send application/i }));

		expect(await screen.findByText('Application received')).toBeInTheDocument();
		expect(
			screen.getByText(/your application is with the organization for review/i)
		).toBeInTheDocument();
		expect(screen.queryByText(/you can't join right now/i)).not.toBeInTheDocument();
	});

	it('surfaces a hard block from the backend in an alert and keeps the form usable', async () => {
		const user = userEvent.setup();
		mockApplyError({ message: 'You are blacklisted from this organization.' });
		renderDialog();

		await user.click(screen.getByRole('button', { name: /send application/i }));

		await waitFor(() => {
			expect(screen.getByRole('alert')).toHaveTextContent(
				'You are blacklisted from this organization.'
			);
		});
		expect(screen.getByLabelText(/message \(optional\)/i)).toBeInTheDocument();
		// The observer's pending→error flip lands a notify-batch after the
		// synchronously written error copy.
		await waitFor(() => {
			expect(screen.getByRole('button', { name: /send application/i })).toBeEnabled();
		});
	});

	// A gate refusal comes back as a full eligibility verdict, which carries no
	// `message`/`detail` — reading it with those keys discarded the actual reason.
	it('explains a gate refusal from the eligibility-shaped 400 and refreshes the CTA verdict', async () => {
		const user = userEvent.setup();
		const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');
		mockApplyError(makeEligibility({ reason_code: 'not_accepting_requests' }));
		renderDialog();

		await user.click(screen.getByRole('button', { name: /send application/i }));

		await waitFor(() => {
			expect(screen.getByRole('alert')).toHaveTextContent(
				"This organization isn't accepting new members right now."
			);
		});
		expect(invalidateSpy).toHaveBeenCalledWith({
			queryKey: ['org', 'acme', 'join-eligibility']
		});
	});

	// An OFFLINE plan whose application is already approved: the backend answers
	// /apply with the existing application and a wait verdict, not a new pending one.
	describe('when the verdict is waiting for offline payment', () => {
		const waitResult = () =>
			makeResult(
				{ status: 'approved' },
				{
					allowed: false,
					next_step: 'wait_for_offline_payment',
					reason_code: 'awaiting_offline_payment'
				}
			);

		it('reports the accepted application with a link to the payment details', async () => {
			const user = userEvent.setup();
			mockApplySuccess(waitResult());
			renderDialog({ planId: 'plan-1', planName: 'Card' });

			await user.click(screen.getByRole('button', { name: /send application/i }));

			expect(
				await screen.findByRole('heading', { name: m['membershipApply.awaitingPaymentTitle']() })
			).toBeVisible();
			expect(
				screen.getByText(m['membershipApply.awaitingPaymentBody']({ orgName: 'Acme' }))
			).toBeInTheDocument();
			expect(
				screen.getByRole('link', { name: m['membershipEligibility.seePaymentDetails']() })
			).toHaveAttribute('href', '/account/memberships');
			// Not the under-review story, and not a membership yet.
			expect(screen.queryByText(m['membershipApply.pendingTitle']())).toBeNull();
			expect(screen.queryByText(m['membershipEligibility.memberBadge']())).toBeNull();
		});

		it('refreshes the member subscription caches', async () => {
			const user = userEvent.setup();
			const spy = vi.spyOn(queryClient, 'invalidateQueries');
			mockApplySuccess(waitResult());
			renderDialog({ planId: 'plan-1' });

			await user.click(screen.getByRole('button', { name: /send application/i }));

			await waitFor(() => {
				expect(spy).toHaveBeenCalledWith({ queryKey: myOrgSubscriptionKey('org-1') });
			});
			expect(spy).toHaveBeenCalledWith({ queryKey: MY_MEMBERSHIPS_KEY });
			expect(spy).toHaveBeenCalledWith({ queryKey: MY_SUBSCRIPTIONS_KEY });
		});
	});

	// The apply endpoint answers 409 (`already_active_member`) for a caller who is
	// already ACTIVE at the target tier, instead of minting a junk application row.
	// The eligibility verdict covers that case and hides the Join CTA, so a 409 only
	// reaches us on a stale verdict — a race backstop, not a retryable failure.
	describe('when the backend refuses with 409 because the caller is already a member', () => {
		it('shows a terminal already-member panel instead of a retryable form error', async () => {
			const user = userEvent.setup();
			mockApplyError({ detail: 'You are already a member at this tier.' }, 409);
			renderDialog();

			await user.click(screen.getByRole('button', { name: /send application/i }));

			expect(await screen.findByRole('heading', { name: "You're already a member" })).toBeVisible();
			expect(screen.getByText('Your membership at Acme is already active.')).toBeInTheDocument();
			// Retrying would only 409 again, so the form — and the alert that would
			// invite a retry — must be gone.
			expect(screen.queryByLabelText(/message \(optional\)/i)).toBeNull();
			expect(screen.queryByRole('alert')).toBeNull();
			expect(screen.queryByRole('button', { name: /send application/i })).toBeNull();
			// The way out of the panel: the hub spells out the member's state.
			expect(
				screen.getByRole('link', { name: m['subscribe.return.checkAccount']() })
			).toHaveAttribute('href', '/account/memberships');
		});

		it('moves focus to the outcome heading when the form is replaced', async () => {
			const user = userEvent.setup();
			mockApplyError({ detail: 'You are already a member at this tier.' }, 409);
			renderDialog();

			await user.click(screen.getByRole('button', { name: /send application/i }));

			const heading = await screen.findByRole('heading', { name: "You're already a member" });
			await waitFor(() => expect(heading).toHaveFocus());
		});

		it('refreshes the stale verdict and the page that rendered the Join CTA', async () => {
			const user = userEvent.setup();
			const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');
			mockApplyError({ detail: 'You are already a member at this tier.' }, 409);
			renderDialog();

			await user.click(screen.getByRole('button', { name: /send application/i }));

			await waitFor(() => {
				expect(invalidateSpy).toHaveBeenCalledWith({
					queryKey: ['org', 'acme', 'join-eligibility']
				});
			});
			// The server-rendered page behind the dialog still thinks the user is not a
			// member — same refresh an instant join performs.
			expect(vi.mocked(invalidateAll)).toHaveBeenCalled();
		});
	});

	// The 409 body is `ApplyConflictSchema`: it carries a machine `reason_code`, which
	// is the only thing the dialog branches on (never the localized `detail`).
	describe('classifying the 409 by its reason code', () => {
		it('reads already_active_member as the already-member panel', async () => {
			const user = userEvent.setup();
			mockApplyError(
				{
					detail: 'whatever the server says',
					reason_code: 'already_active_member',
					next_step: 'already_member'
				},
				409
			);
			renderDialog();

			await user.click(screen.getByRole('button', { name: /send application/i }));

			expect(
				await screen.findByRole('heading', { name: m['membershipApply.alreadyMemberTitle']() })
			).toBeVisible();
			expect(screen.getByText(m['membershipEligibility.memberBadge']())).toBeInTheDocument();
		});

		it('reads awaiting_offline_payment as the accepted, awaiting-payment outcome', async () => {
			const user = userEvent.setup();
			const spy = vi.spyOn(queryClient, 'invalidateQueries');
			mockApplyError(
				{
					detail: 'Awaiting payment.',
					reason_code: 'awaiting_offline_payment',
					next_step: 'wait_for_offline_payment'
				},
				409
			);
			renderDialog();

			await user.click(screen.getByRole('button', { name: /send application/i }));

			const heading = await screen.findByRole('heading', {
				name: m['membershipApply.awaitingPaymentTitle']()
			});
			expect(heading).toBeVisible();
			await waitFor(() => expect(heading).toHaveFocus());
			expect(
				screen.getByText(m['membershipApply.awaitingPaymentBody']({ orgName: 'Acme' }))
			).toBeInTheDocument();
			expect(
				screen.getByRole('link', { name: m['membershipEligibility.seePaymentDetails']() })
			).toHaveAttribute('href', '/account/memberships');
			// Not a member yet, and not an error.
			expect(screen.queryByText(m['membershipEligibility.memberBadge']())).toBeNull();
			expect(screen.queryByText(m['membershipApply.alreadyMemberTitle']())).toBeNull();
			expect(screen.queryByRole('alert')).toBeNull();
			await waitFor(() => {
				expect(spy).toHaveBeenCalledWith({ queryKey: MY_MEMBERSHIPS_KEY });
			});
			expect(spy).toHaveBeenCalledWith({ queryKey: ['org', 'acme', 'join-eligibility'] });
			// The 409 carries no organization id, so the per-org caches go by prefix.
			expect(spy).toHaveBeenCalledWith({ queryKey: ['me', 'org'] });
		});

		it('trusts reason_code over a contradictory next_step', async () => {
			const user = userEvent.setup();
			mockApplyError(
				{
					detail: 'whatever',
					reason_code: 'already_active_member',
					next_step: 'wait_for_offline_payment'
				},
				409
			);
			renderDialog();

			await user.click(screen.getByRole('button', { name: /send application/i }));

			expect(
				await screen.findByRole('heading', { name: m['membershipApply.alreadyMemberTitle']() })
			).toBeVisible();
		});

		it('falls back to the already-member panel for an unexpected 409 body', async () => {
			const user = userEvent.setup();
			mockApplyError({ reason_code: 'something_new', next_step: 42 }, 409);
			renderDialog();

			await user.click(screen.getByRole('button', { name: /send application/i }));

			expect(
				await screen.findByRole('heading', { name: m['membershipApply.alreadyMemberTitle']() })
			).toBeVisible();
		});
	});

	it('still shows a flat detail refusal verbatim', async () => {
		const user = userEvent.setup();
		mockApplyError({ detail: 'Plan not available' });
		renderDialog();

		await user.click(screen.getByRole('button', { name: /send application/i }));

		await waitFor(() => {
			expect(screen.getByRole('alert')).toHaveTextContent('Plan not available');
		});
	});

	it('falls back to generic error copy when the backend sends no message', async () => {
		const user = userEvent.setup();
		mockApplyError(undefined);
		renderDialog();

		await user.click(screen.getByRole('button', { name: /send application/i }));

		await waitFor(() => {
			expect(screen.getByRole('alert')).toHaveTextContent(/could not send your application/i);
		});
	});

	// The reset hangs off `open` becoming true, not false: resetting on close
	// blanked the outcome panel mid-way through the dialog's exit animation. That
	// flash is not observable here (jsdom runs no animations, so bits-ui drops the
	// content synchronously on close) — this pins the invariant the move must not
	// break: whichever edge resets, a reopened dialog starts from a blank form.
	it('starts blank when reopened after an outcome', async () => {
		const user = userEvent.setup();
		mockApplySuccess(makeResult({ status: 'pending' }, { next_step: 'wait_for_approval' }));
		const { rerender } = renderDialog();

		await typeMessage(user, 'let me in');
		await user.click(screen.getByRole('button', { name: /send application/i }));
		expect(await screen.findByText('Application received')).toBeInTheDocument();

		// `rerender` treats a top-level `props` key as its legacy call shape and
		// unwraps one level, so the wrapper's own props are nested under it. The
		// resulting deprecation warning is expected, not a signal.
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
		const childProps = {
			onOpenChange: vi.fn(),
			organizationSlug: 'acme',
			organizationName: 'Acme',
			mode: 'join'
		};
		await rerender({
			props: {
				client: queryClient,
				component: ApplyDialog,
				componentProps: { ...childProps, open: false }
			}
		});
		await waitFor(() => expect(screen.queryByText('Application received')).toBeNull());

		await rerender({
			props: {
				client: queryClient,
				component: ApplyDialog,
				componentProps: { ...childProps, open: true }
			}
		});
		warn.mockRestore();

		// The remounted content resubscribes to the mutation observer a tick after
		// it lands, so the submit button reads its stale in-flight label until then.
		await waitFor(() => {
			expect(screen.getByRole('button', { name: /send application/i })).toBeEnabled();
		});
		const textarea = screen.getByLabelText(/message \(optional\)/i);
		expect(textarea).toHaveValue('');
		expect(screen.getByText('0/500')).toBeInTheDocument();
		expect(screen.queryByText('Application received')).toBeNull();
	});

	it('asks the caller to close when Cancel is pressed', async () => {
		const user = userEvent.setup();
		const { onOpenChange } = renderDialog();

		await user.click(screen.getByRole('button', { name: /^cancel$/i }));

		expect(onOpenChange).toHaveBeenCalledWith(false);
	});

	describe('while the application is in flight', () => {
		/** Leaves the mutation pending forever so the guard stays engaged. */
		function renderPending() {
			// Definite assignment: the Promise executor runs synchronously.
			let release!: (value: unknown) => void;
			vi.mocked(memembershipapplicationsApply).mockReturnValue(
				new Promise((resolve) => {
					release = resolve;
				}) as unknown as ReturnType<typeof memembershipapplicationsApply>
			);
			const handles = renderDialog();
			return { ...handles, release };
		}

		async function submit(user: ReturnType<typeof userEvent.setup>) {
			await user.click(screen.getByRole('button', { name: /send application/i }));
			await waitFor(() => {
				expect(screen.getByRole('button', { name: /sending/i })).toBeDisabled();
			});
		}

		it('blocks every dismissal route until it settles', async () => {
			const user = userEvent.setup();
			const { onOpenChange, release } = renderPending();
			await submit(user);

			await user.keyboard('{Escape}');
			expect(onOpenChange).not.toHaveBeenCalled();
			expect(screen.queryByRole('button', { name: /close/i })).toBeNull();

			await user.click(screen.getByRole('button', { name: /^cancel$/i }));
			expect(onOpenChange).not.toHaveBeenCalled();

			release({
				data: undefined,
				error: { message: 'Nope.' },
				response: { ok: false }
			});
			await waitFor(() => {
				expect(screen.getByRole('alert')).toHaveTextContent('Nope.');
			});
			await waitFor(() => {
				expect(screen.getByRole('button', { name: /close/i })).toBeInTheDocument();
			});
		});
	});

	describe('complete-profile refusal (#1455)', () => {
		it('shows the profile step instead of the form and the error', async () => {
			const user = userEvent.setup();
			mockApplyError({
				allowed: false,
				organization_id: 'org-1',
				tier_id: 't-1',
				plan_id: null,
				reason: 'Complete your profile.',
				reason_code: 'requires_full_profile',
				next_step: 'complete_profile',
				missing_profile_fields: ['pronouns'],
				questionnaire_id: null,
				application_id: null,
				retry_on: null
			});
			renderDialog({ tierId: 't-1' });

			await user.click(screen.getByRole('button', { name: m['membershipApply.submit']() }));

			const step = await screen.findByTestId('membership-profile-step');
			expect(step).toHaveTextContent(m['eligibility.profileField.pronouns']());
			const href = within(step).getByRole('link').getAttribute('href') ?? '';
			expect(href).toContain('/account/profile');
			expect(href).toContain('gate=membership_profile');
			expect(href).toContain(encodeURIComponent('/org/acme/membership'));
			expect(screen.queryByRole('alert')).toBeNull();
			expect(screen.queryByLabelText(/message \(optional\)/i)).toBeNull();
			expect(screen.queryByRole('button', { name: m['membershipApply.submit']() })).toBeNull();
			// Focus lands on the step's own heading, not the dialog's Apply title.
			await waitFor(() => expect(within(step).getByRole('heading')).toHaveFocus());
		});
	});

	describe('join copy (#1437)', () => {
		it('says "Join now" and promises an instant membership when the join is instant', () => {
			renderDialog({ instantJoin: true });

			expect(
				screen.getByRole('button', { name: m['membershipFlow.joinNow']() })
			).toBeInTheDocument();
			expect(screen.getByText(m['membershipFlow.instantHelper']())).toBeInTheDocument();
			expect(screen.queryByText(m['membershipFlow.reviewHelper']())).toBeNull();
			expect(screen.queryByRole('button', { name: m['membershipApply.submit']() })).toBeNull();
		});

		it('says "Send application" and warns about the review when the join is not instant', () => {
			renderDialog({ instantJoin: false });

			expect(
				screen.getByRole('button', { name: m['membershipApply.submit']() })
			).toBeInTheDocument();
			expect(screen.getByText(m['membershipFlow.reviewHelper']())).toBeInTheDocument();
			expect(screen.queryByText(m['membershipFlow.instantHelper']())).toBeNull();
		});

		it('keeps the review wording when re-applying, even if instantJoin is set', () => {
			renderDialog({ mode: 'reapply', instantJoin: true });

			expect(
				screen.getByRole('button', { name: m['membershipApply.submit']() })
			).toBeInTheDocument();
			expect(screen.getByText(m['membershipFlow.reviewHelper']())).toBeInTheDocument();
		});
	});
});
