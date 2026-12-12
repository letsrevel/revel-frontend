import * as m from '$lib/paraglide/messages.js';
import { render, within, screen, waitFor } from '@testing-library/svelte';
import { userEvent } from '@testing-library/user-event';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { QueryClient } from '@tanstack/svelte-query';
import QueryClientTestWrapper from '$lib/test-utils/QueryClientTestWrapper.svelte';
import Page from './+page.svelte';
import type { QuestionnaireSchema } from '$lib/api/generated/types.gen';

const submitMock = vi.hoisted(() => vi.fn());
vi.mock('$lib/api', () => ({
	memembershipquestionnaireSubmitMembershipQuestionnaire: submitMock
}));

const toastInfo = vi.hoisted(() => vi.fn());
const toastSuccess = vi.hoisted(() => vi.fn());
const toastError = vi.hoisted(() => vi.fn());
vi.mock('svelte-sonner', () => ({
	toast: { info: toastInfo, success: toastSuccess, error: toastError }
}));

const applyMock = vi.hoisted(() => vi.fn());
const eligibilityMock = vi.hoisted(() => vi.fn());
vi.mock('$lib/api/generated/sdk.gen', () => ({
	memembershipapplicationsApply: applyMock,
	memembershipapplicationsGetJoinEligibility: eligibilityMock
}));

const gotoMock = vi.hoisted(() => vi.fn());
const invalidateAllMock = vi.hoisted(() => vi.fn());
vi.mock('$app/navigation', () => ({ goto: gotoMock, invalidateAll: invalidateAllMock }));

const pageUrl = vi.hoisted(() => ({ search: '' }));
vi.mock('$app/state', () => ({
	page: {
		get url() {
			return new URL(`http://localhost/org/acme/questionnaire/q-1${pageUrl.search}`);
		}
	}
}));

vi.mock('$lib/stores/auth.svelte', () => ({ authStore: { accessToken: 'tok' } }));

/** No questions: every "required" answer is vacuously given, so Submit is live. */
const QUESTIONNAIRE: QuestionnaireSchema = {
	id: 'q-1',
	name: 'Membership questionnaire',
	description: null,
	multiple_choice_questions: [],
	free_text_questions: [],
	file_upload_questions: []
};

type TierHint = {
	id: string;
	questionnaire_id?: string | null;
	requires_approval: boolean;
	has_plans: boolean;
};

const INSTANT_TIER: TierHint = {
	id: 't1',
	questionnaire_id: 'q-1',
	requires_approval: false,
	has_plans: false
};
const APPROVAL_TIER: TierHint = { id: 't2', requires_approval: true, has_plans: false };
const PAID_TIER: TierHint = { id: 't3', requires_approval: false, has_plans: true };

let siteKey: string | null = null;

function dataWith(tiers: TierHint[]) {
	return {
		turnstileSiteKey: siteKey,
		organization: { id: 'org-1', name: 'Acme', slug: 'acme' },
		questionnaire: QUESTIONNAIRE,
		tiers
	};
}

describe('Membership questionnaire fill page', () => {
	let queryClient: QueryClient;

	function renderPage(returnUrl = '', tiers: TierHint[] = []) {
		pageUrl.search = returnUrl ? `?returnUrl=${encodeURIComponent(returnUrl)}` : '';
		return render(QueryClientTestWrapper, {
			props: {
				client: queryClient,
				component: Page,
				// The page only reads `data`; `$types` PageData is structural here.
				componentProps: { data: dataWith(tiers) } as unknown as Record<string, unknown>
			}
		});
	}

	async function submit() {
		const user = userEvent.setup();
		await user.click(screen.getByRole('button', { name: 'Submit Questionnaire' }));
	}

	beforeEach(() => {
		siteKey = null;
		submitMock.mockReset();
		toastInfo.mockReset();
		toastSuccess.mockReset();
		toastError.mockReset();
		gotoMock.mockReset();
		invalidateAllMock.mockReset();
		applyMock.mockReset();
		eligibilityMock.mockReset();
		queryClient = new QueryClient({
			defaultOptions: { queries: { retry: false }, mutations: { retry: false } }
		});
	});

	it('keeps the action buttons in reading order, also when they stack on narrow screens', () => {
		renderPage();
		const cancel = screen.getByRole('button', { name: 'Cancel' });
		const submitButton = screen.getByRole('button', { name: 'Submit Questionnaire' });
		// Focus follows the DOM: Cancel, then Submit.
		expect(
			cancel.compareDocumentPosition(submitButton) & Node.DOCUMENT_POSITION_FOLLOWING
		).toBeTruthy();
		// A reversed flex direction would show them in the other order than focus follows.
		const row = cancel.parentElement as HTMLElement;
		expect(row).toBe(submitButton.parentElement);
		expect(row.className).not.toMatch(/reverse/);
		// Narrow screens: both buttons fill the card width, so neither overflows it.
		expect(row.classList).toContain('w-full');
		expect(cancel.classList).toContain('w-full');
		expect(submitButton.classList).toContain('w-full');
	});

	/**
	 * The submit endpoint answers with the SUBMISSION shape on every path (the
	 * grader is queued on commit), so `requires_evaluation` is the whole signal —
	 * see the `isAutoAccepted` comment on the page.
	 */
	function submissionResponse(requiresEvaluation: boolean) {
		return {
			data: {
				id: 'sub-1',
				questionnaire_id: 'q-1',
				status: 'ready',
				submitted_at: '2026-07-27T10:00:00Z',
				requires_evaluation: requiresEvaluation
			},
			error: undefined
		};
	}

	describe('post-submit copy (#697)', () => {
		it('tells a gate-clearing submission it passed, and does not redirect', async () => {
			// `requires_evaluation: false` is the backend's documented "grants access
			// without any evaluation" flag — nobody will review this, so the generic
			// pending toast would be false.
			submitMock.mockResolvedValue(submissionResponse(false));
			renderPage();
			await submit();

			await waitFor(() => expect(toastSuccess).toHaveBeenCalledTimes(1));
			expect(toastSuccess).toHaveBeenCalledWith('Questionnaire passed — you can continue joining.');
			expect(toastInfo).not.toHaveBeenCalled();
			// The inline panel takes over instead of a bounce back to the org page.
			expect(await screen.findByText('Questionnaire approved')).toBeInTheDocument();
			expect(gotoMock).not.toHaveBeenCalled();
		});

		it('never promises membership on the gate-clear path', async () => {
			// Clearing the questionnaire gate only turns the org CTA back into a
			// plain "Join" — the application is still owed. Neither the toast nor the
			// panel may claim the user is in.
			submitMock.mockResolvedValue(submissionResponse(false));
			renderPage();
			await submit();

			await waitFor(() => expect(toastSuccess).toHaveBeenCalledTimes(1));
			const toastCopy = toastSuccess.mock.calls[0][0] as string;
			expect(toastCopy).not.toMatch(/member/i);
			expect(toastCopy).not.toMatch(/welcome/i);
			expect(screen.getByText(/you can continue joining acme now/i)).toBeInTheDocument();
		});

		it('keeps the pending copy when an evaluation really is owed', async () => {
			// The grader runs asynchronously, so at response time the outcome is
			// genuinely unknown, and the redirect stands. The copy must fit BOTH
			// owners of this path — an LLM auto-grader and a human reviewer — so it
			// says "evaluated" rather than "the organization will review it", which
			// is literally false for the AUTOMATIC mode that dominates here.
			submitMock.mockResolvedValue(submissionResponse(true));
			renderPage();
			await submit();

			await waitFor(() => expect(toastInfo).toHaveBeenCalledTimes(1));
			const pendingCopy = toastInfo.mock.calls[0][0] as string;
			expect(pendingCopy).toBe(
				"Questionnaire submitted — we'll let you know once it's been evaluated."
			);
			// Neutral on WHO evaluates: an LLM pass is not an organization review.
			expect(pendingCopy).not.toMatch(/organization will review/i);
			expect(toastSuccess).not.toHaveBeenCalled();
			await waitFor(() => expect(gotoMock).toHaveBeenCalledTimes(1));
			expect(screen.queryByText('Questionnaire approved')).toBeNull();
		});

		it('reads an inline approved evaluation as a gate clear', async () => {
			// Defensive branch: the response model admits the evaluation shape even
			// though this endpoint never returns it today.
			submitMock.mockResolvedValue({
				data: {
					submission: {
						id: 'sub-1',
						questionnaire_id: 'q-1',
						status: 'ready',
						submitted_at: '2026-07-27T10:00:00Z',
						requires_evaluation: true
					},
					score: '10.00',
					status: 'approved'
				},
				error: undefined
			});
			renderPage();
			await submit();

			await waitFor(() => expect(toastSuccess).toHaveBeenCalledTimes(1));
			expect(toastInfo).not.toHaveBeenCalled();
			expect(gotoMock).not.toHaveBeenCalled();
		});

		it('leaves a rejected inline evaluation on the review copy', async () => {
			submitMock.mockResolvedValue({
				data: {
					submission: {
						id: 'sub-1',
						questionnaire_id: 'q-1',
						status: 'ready',
						submitted_at: '2026-07-27T10:00:00Z',
						requires_evaluation: true
					},
					score: '1.00',
					status: 'rejected'
				},
				error: undefined
			});
			renderPage();
			await submit();

			await waitFor(() => expect(toastInfo).toHaveBeenCalledTimes(1));
			expect(toastSuccess).not.toHaveBeenCalled();
		});
	});

	describe('returnUrl (#1154)', () => {
		it('goes back to the returnUrl after a pending-review submit', async () => {
			submitMock.mockResolvedValue(submissionResponse(true));
			renderPage('/events/acme/gala');
			await submit();

			await waitFor(() => expect(gotoMock).toHaveBeenCalledTimes(1));
			expect(gotoMock).toHaveBeenCalledWith('/events/acme/gala', { invalidateAll: true });
		});

		it('returns to the tier anchor on the membership page after a pending submit', async () => {
			submitMock.mockResolvedValue(submissionResponse(true));
			renderPage('/org/acme/membership#tier-t1');
			await submit();

			await waitFor(() => expect(gotoMock).toHaveBeenCalledTimes(1));
			expect(gotoMock).toHaveBeenCalledWith('/org/acme/membership#tier-t1', {
				invalidateAll: true
			});
		});

		it('continues to the membership returnUrl itself, not a self-nested copy', async () => {
			submitMock.mockResolvedValue(submissionResponse(false));
			renderPage('/org/acme/membership#tier-t1');
			await submit();

			const link = await screen.findByRole('link', { name: 'Continue joining' });
			expect(link).toHaveAttribute('href', '/org/acme/membership#tier-t1');
		});

		it('goes to the org page after a pending submit when there is no returnUrl', async () => {
			submitMock.mockResolvedValue(submissionResponse(true));
			renderPage();
			await submit();

			await waitFor(() => expect(gotoMock).toHaveBeenCalledTimes(1));
			expect(gotoMock).toHaveBeenCalledWith('/org/acme');
		});

		it('ignores an unsafe returnUrl', async () => {
			submitMock.mockResolvedValue(submissionResponse(true));
			renderPage('//evil.com');
			await submit();

			await waitFor(() => expect(gotoMock).toHaveBeenCalledTimes(1));
			expect(gotoMock).toHaveBeenCalledWith('/org/acme');
		});

		it('keeps the header link pointing at the org profile', () => {
			renderPage('/events/acme/gala');
			expect(screen.getByRole('link', { name: /back to acme/i })).toHaveAttribute(
				'href',
				'/org/acme'
			);
		});

		it('points the auto-accepted panel at the membership page, keeping the returnUrl', async () => {
			submitMock.mockResolvedValue(submissionResponse(false));
			renderPage('/events/acme/gala');
			await submit();

			const link = await screen.findByRole('link', { name: 'Continue joining' });
			expect(link).toHaveAttribute(
				'href',
				`/org/acme/membership?returnUrl=${encodeURIComponent('/events/acme/gala')}`
			);
			expect(gotoMock).not.toHaveBeenCalled();
		});
	});
	describe('one-click join after an auto-accepted questionnaire (#1437)', () => {
		const INSTANT_VERDICT = {
			data: { allowed: true, next_step: null, reason_code: null },
			error: undefined
		};
		const APPLY_OK = {
			data: {
				application: { status: 'completed', organization_id: 'org-1' },
				eligibility: { allowed: true, next_step: null, reason_code: null }
			},
			error: undefined,
			response: { status: 200 }
		};

		async function acceptAndFindJoin(returnUrl: string, tiers: TierHint[]) {
			submitMock.mockResolvedValue(submissionResponse(false));
			renderPage(returnUrl, tiers);
			await submit();
		}

		it('joins right on the page, once, with the tier id', async () => {
			eligibilityMock.mockResolvedValue(INSTANT_VERDICT);
			let resolveApply: (v: unknown) => void = vi.fn();
			applyMock.mockReturnValue(new Promise((r) => (resolveApply = r)));
			await acceptAndFindJoin('/org/acme/membership#tier-t1', [INSTANT_TIER]);

			const user = userEvent.setup();
			const button = await screen.findByRole('button', { name: 'Join Acme now' });
			await user.click(button);
			await user.click(button);

			await waitFor(() => expect(applyMock).toHaveBeenCalledTimes(1));
			expect(applyMock.mock.calls[0][0].body.tier_id).toBe('t1');
			const busy = await screen.findByRole('button', { name: 'Joining…' });
			expect(busy).toBeDisabled();
			expect(busy).toHaveAttribute('aria-busy', 'true');

			resolveApply(APPLY_OK);
			const heading = await screen.findByRole('heading', { name: "You're in!" });
			expect(heading).toBeInTheDocument();
			expect(screen.queryByRole('button', { name: /Join Acme now/ })).toBeNull();
			await waitFor(() => expect(heading).toHaveFocus());
			expect(applyMock).toHaveBeenCalledTimes(1);
		});

		it('offers the way back to the event the applicant started from (#1154)', async () => {
			eligibilityMock.mockResolvedValue(INSTANT_VERDICT);
			applyMock.mockResolvedValue(APPLY_OK);
			await acceptAndFindJoin(
				`/org/acme/membership?returnUrl=${encodeURIComponent('/events/acme/gala')}#tier-t1`,
				[INSTANT_TIER]
			);

			const user = userEvent.setup();
			await user.click(await screen.findByRole('button', { name: 'Join Acme now' }));

			expect(await screen.findByRole('link', { name: 'Back to the event' })).toHaveAttribute(
				'href',
				'/events/acme/gala'
			);
		});

		it('shows the error and lets the user try again', async () => {
			eligibilityMock.mockResolvedValue(INSTANT_VERDICT);
			applyMock.mockResolvedValue({
				data: undefined,
				error: { detail: 'The organization is full.' },
				response: { status: 400 }
			});
			await acceptAndFindJoin('/org/acme/membership#tier-t1', [INSTANT_TIER]);

			const user = userEvent.setup();
			await user.click(await screen.findByRole('button', { name: 'Join Acme now' }));

			expect(await screen.findByRole('alert')).toHaveTextContent('The organization is full.');
			await waitFor(() =>
				expect(screen.getByRole('button', { name: 'Join Acme now' })).toBeEnabled()
			);
		});

		it('keeps a gate refusal readable after the refreshed verdict hides the button', async () => {
			eligibilityMock
				.mockResolvedValueOnce(INSTANT_VERDICT)
				.mockResolvedValue({ data: { allowed: false, reason_code: 'not_accepting_requests' } });
			applyMock.mockResolvedValue({
				data: undefined,
				error: { allowed: false, reason_code: 'not_accepting_requests' },
				response: { status: 400 }
			});
			await acceptAndFindJoin('/org/acme/membership#tier-t1', [INSTANT_TIER]);

			const user = userEvent.setup();
			await user.click(await screen.findByRole('button', { name: 'Join Acme now' }));

			expect(await screen.findByRole('link', { name: 'Continue joining' })).toBeInTheDocument();
			expect(screen.getByRole('alert')).not.toBeEmptyDOMElement();
		});

		it('offers "Continue to your application" for a tier that needs approval', async () => {
			await acceptAndFindJoin('/org/acme/membership#tier-t2', [APPROVAL_TIER]);

			const link = await screen.findByRole('link', { name: 'Continue to your application' });
			expect(link).toHaveAttribute('href', '/org/acme/membership#tier-t2');
			expect(screen.queryByRole('button', { name: /Join Acme now/ })).toBeNull();
			// The verdict is asked (the backend may have joined the user); it grants no join button.
			await waitFor(() => expect(eligibilityMock).toHaveBeenCalled());
			expect(screen.queryByRole('button', { name: /Join Acme now/ })).toBeNull();
		});

		it('keeps "Continue joining" for a tier with plans', async () => {
			await acceptAndFindJoin('/org/acme/membership#tier-t3', [PAID_TIER]);

			expect(await screen.findByRole('link', { name: 'Continue joining' })).toBeInTheDocument();
			// The verdict is asked (the backend may have joined the user); it grants no join button.
			await waitFor(() => expect(eligibilityMock).toHaveBeenCalled());
			expect(screen.queryByRole('button', { name: /Join Acme now/ })).toBeNull();
		});

		it('ignores a hint that is not an org tier, and never applies', async () => {
			await acceptAndFindJoin('/org/acme/membership#tier-unknown', [INSTANT_TIER]);

			expect(await screen.findByRole('link', { name: 'Continue joining' })).toBeInTheDocument();
			expect(screen.queryByRole('button', { name: /Join Acme now/ })).toBeNull();
			expect(eligibilityMock).not.toHaveBeenCalled();
			expect(applyMock).not.toHaveBeenCalled();
		});

		it('keeps "Continue joining" when the verdict is not an instant join', async () => {
			eligibilityMock.mockResolvedValue({
				data: { allowed: true, next_step: null, reason_code: 'requires_approval' },
				error: undefined
			});
			await acceptAndFindJoin('/org/acme/membership#tier-t1', [INSTANT_TIER]);

			await waitFor(() => expect(eligibilityMock).toHaveBeenCalledTimes(1));
			expect(await screen.findByRole('link', { name: 'Continue joining' })).toBeInTheDocument();
			expect(screen.queryByRole('button', { name: /Join Acme now/ })).toBeNull();
			expect(applyMock).not.toHaveBeenCalled();
		});

		it('keeps "Continue joining" when the verdict request fails', async () => {
			eligibilityMock.mockResolvedValue({ data: undefined, error: { detail: 'x' } });
			await acceptAndFindJoin('/org/acme/membership#tier-t1', [INSTANT_TIER]);

			await waitFor(() => expect(eligibilityMock).toHaveBeenCalledTimes(1));
			expect(await screen.findByRole('link', { name: 'Continue joining' })).toBeInTheDocument();
			expect(applyMock).not.toHaveBeenCalled();
		});
	});

	describe('joins on approval (#1450, #1455)', () => {
		const MEMBER_VERDICT = {
			data: { allowed: false, next_step: 'already_member', reason_code: null },
			error: undefined
		};

		it('does not claim a join when a submit that needs no evaluation meets an already_member verdict', async () => {
			// `requires_evaluation: false` creates no evaluation, so the backend never
			// joins anyone here: the verdict can only mean they were members before.
			eligibilityMock.mockResolvedValue(MEMBER_VERDICT);
			submitMock.mockResolvedValue(submissionResponse(false));
			renderPage('', [INSTANT_TIER]);
			await submit();

			expect(await screen.findByText('Questionnaire approved')).toBeInTheDocument();
			await waitFor(() => expect(eligibilityMock).toHaveBeenCalled());
			expect(screen.queryByRole('heading', { name: "You're now a member of Acme" })).toBeNull();
			expect(invalidateAllMock).not.toHaveBeenCalled();
		});

		describe('pending submit on a tier this questionnaire joins', () => {
			const WAITING = {
				data: { allowed: false, next_step: 'wait_for_questionnaire_evaluation' },
				error: undefined
			};

			beforeEach(() => {
				vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
				invalidateAllMock.mockReset();
			});
			afterEach(() => {
				vi.useRealTimers();
			});

			it('waits on the page, polls the verdict, and says so once the user is a member', async () => {
				eligibilityMock.mockResolvedValue(WAITING);
				submitMock.mockResolvedValue(submissionResponse(true));
				renderPage('', [INSTANT_TIER]);
				await submit();

				const waiting = await screen.findByRole('heading', {
					name: 'Your answers are being reviewed'
				});
				await waitFor(() => expect(waiting).toHaveFocus());
				expect(toastInfo).not.toHaveBeenCalled();
				expect(gotoMock).not.toHaveBeenCalled();
				expect(screen.queryByRole('form')).toBeNull();
				await waitFor(() => expect(eligibilityMock).toHaveBeenCalledTimes(1));

				await vi.advanceTimersByTimeAsync(10_000);
				expect(eligibilityMock).toHaveBeenCalledTimes(2);
				expect(invalidateAllMock).not.toHaveBeenCalled();

				eligibilityMock.mockResolvedValue(MEMBER_VERDICT);
				await vi.advanceTimersByTimeAsync(10_000);
				const member = await screen.findByRole('heading', { name: "You're now a member of Acme" });
				await waitFor(() => expect(member).toHaveFocus());
				await waitFor(() => expect(invalidateAllMock).toHaveBeenCalledTimes(1));
				const calls = eligibilityMock.mock.calls.length;
				await vi.advanceTimersByTimeAsync(30_000);
				expect(eligibilityMock).toHaveBeenCalledTimes(calls);
				expect(invalidateAllMock).toHaveBeenCalledTimes(1);
				expect(
					screen.queryByRole('heading', { name: 'Your answers are being reviewed' })
				).toBeNull();
			});

			async function waitThenAnswer(next: Record<string, unknown>) {
				eligibilityMock.mockResolvedValue(WAITING);
				submitMock.mockResolvedValue(submissionResponse(true));
				renderPage('', [INSTANT_TIER]);
				await submit();
				await screen.findByRole('heading', { name: 'Your answers are being reviewed' });
				await waitFor(() => expect(eligibilityMock).toHaveBeenCalledTimes(1));
				eligibilityMock.mockResolvedValue({ data: { allowed: false, ...next }, error: undefined });
				await vi.advanceTimersByTimeAsync(10_000);
			}

			it('stops waiting and says the verdict when the review ends in a cooldown', async () => {
				await waitThenAnswer({
					reason_code: 'membership_questionnaire_retake_cooldown',
					next_step: 'wait_to_retake_questionnaire'
				});
				const done = await screen.findByRole('heading', { name: 'Your answers were reviewed' });
				await waitFor(() => expect(done).toHaveFocus());
				expect(
					screen.getByText(
						m['membershipEligibility.reason.membership_questionnaire_retake_cooldown']()
					)
				).toBeInTheDocument();
				const calls = eligibilityMock.mock.calls.length;
				await vi.advanceTimersByTimeAsync(30_000);
				expect(eligibilityMock).toHaveBeenCalledTimes(calls);
				expect(invalidateAllMock).not.toHaveBeenCalled();
			});

			it('ends the wait on a fresh submit_questionnaire (refused, retake allowed at once)', async () => {
				await waitThenAnswer({
					reason_code: 'membership_questionnaire_missing',
					next_step: 'submit_questionnaire'
				});
				await screen.findByRole('heading', { name: 'Your answers were reviewed' });
				expect(
					screen.getByText(m['membershipEligibility.reason.membership_questionnaire_missing']())
				).toBeInTheDocument();
			});

			it('shows the profile step when an earlier gate asks for a complete profile', async () => {
				await waitThenAnswer({
					reason_code: 'requires_full_profile',
					next_step: 'complete_profile',
					missing_profile_fields: ['pronouns']
				});
				const step = await screen.findByTestId('membership-profile-step');
				expect(within(step).getByRole('link')).toHaveAttribute(
					'href',
					expect.stringContaining('gate=membership_profile')
				);
				expect(screen.queryByRole('heading', { name: 'Your answers were reviewed' })).toBeNull();
				const calls = eligibilityMock.mock.calls.length;
				await vi.advanceTimersByTimeAsync(30_000);
				expect(eligibilityMock).toHaveBeenCalledTimes(calls);
			});

			it('keeps the settled panel when the verdict is fetched again later', async () => {
				await waitThenAnswer({
					reason_code: 'membership_questionnaire_retake_cooldown',
					next_step: 'wait_to_retake_questionnaire'
				});
				await screen.findByRole('heading', { name: 'Your answers were reviewed' });
				const calls = eligibilityMock.mock.calls.length;
				eligibilityMock.mockResolvedValue(WAITING);
				await queryClient.invalidateQueries({ queryKey: ['org', 'acme', 'join-eligibility'] });
				await waitFor(() => expect(eligibilityMock.mock.calls.length).toBeGreaterThan(calls));
				await vi.advanceTimersByTimeAsync(0);
				expect(
					screen.getByRole('heading', { name: 'Your answers were reviewed' })
				).toBeInTheDocument();
				expect(
					screen.queryByRole('heading', { name: 'Your answers are being reviewed' })
				).toBeNull();
			});

			it('keeps the way back to the membership page the applicant came from', async () => {
				eligibilityMock.mockResolvedValue(WAITING);
				submitMock.mockResolvedValue(submissionResponse(true));
				renderPage('/org/acme/membership#tier-t1', [INSTANT_TIER]);
				await submit();
				await screen.findByRole('heading', { name: 'Your answers are being reviewed' });
				expect(
					screen.getByRole('link', { name: m['membershipPlans.viewMembership']() })
				).toHaveAttribute('href', '/org/acme/membership#tier-t1');
			});

			it('offers Check again after the window and keeps it mounted when pressed', async () => {
				eligibilityMock.mockResolvedValue(WAITING);
				submitMock.mockResolvedValue(submissionResponse(true));
				renderPage('', [INSTANT_TIER]);
				await submit();
				await screen.findByRole('heading', { name: 'Your answers are being reviewed' });
				expect(screen.queryByRole('button', { name: 'Check again' })).toBeNull();

				await vi.advanceTimersByTimeAsync(5 * 60_000);
				const button = await screen.findByRole('button', { name: 'Check again' });
				const before = eligibilityMock.mock.calls.length;
				button.focus();
				button.click();
				await vi.advanceTimersByTimeAsync(0);
				expect(eligibilityMock.mock.calls.length).toBe(before + 1);
				expect(screen.getByRole('button', { name: 'Check again' })).toBe(button);
				expect(button).toHaveFocus();
			});
		});

		it('uses the joins-on-approval toast and bounces for a pending submit when the tier is not joined here', async () => {
			// A tier with plans is never joined by an approval: today's behaviour stays.
			submitMock.mockResolvedValue(submissionResponse(true));
			renderPage('/org/acme/membership#tier-t3', [{ ...PAID_TIER, questionnaire_id: 'q-1' }]);
			await submit();

			await waitFor(() => expect(toastInfo).toHaveBeenCalledTimes(1));
			expect(toastInfo.mock.calls[0][0]).toMatch(/evaluated/);
			await waitFor(() => expect(gotoMock).toHaveBeenCalledTimes(1));
			expect(screen.queryByRole('heading', { name: 'Your answers are being reviewed' })).toBeNull();
		});

		it('keeps the plain pending toast when the tier is gated by another questionnaire', async () => {
			submitMock.mockResolvedValue(submissionResponse(true));
			renderPage('/org/acme/membership#tier-t1', [{ ...INSTANT_TIER, questionnaire_id: 'other' }]);
			await submit();

			await waitFor(() => expect(toastInfo).toHaveBeenCalledTimes(1));
			expect(toastInfo.mock.calls[0][0]).toMatch(/evaluated/);
		});

		it('shows the profile step when the one-click join is refused for an incomplete profile', async () => {
			eligibilityMock.mockResolvedValue({
				data: { allowed: true, next_step: null, reason_code: null },
				error: undefined
			});
			applyMock.mockResolvedValue({
				data: undefined,
				error: { allowed: false, next_step: 'complete_profile', missing_profile_fields: ['bio'] },
				response: { status: 400 }
			});
			submitMock.mockResolvedValue(submissionResponse(false));
			renderPage('/org/acme/membership#tier-t1', [{ ...INSTANT_TIER, questionnaire_id: 'other' }]);
			await submit();

			const user = userEvent.setup();
			await user.click(await screen.findByRole('button', { name: 'Join Acme now' }));

			const step = await screen.findByTestId('membership-profile-step');
			expect(step.querySelector('h3')).not.toBeNull();
			expect(screen.getByRole('link', { name: /profile/i })).toHaveAttribute(
				'href',
				expect.stringContaining('/account/profile?gate=membership_profile')
			);
			expect(screen.queryByRole('alert')).toBeNull();
		});
	});

	describe('Turnstile bot protection', () => {
		const api = { render: vi.fn(), reset: vi.fn(), remove: vi.fn() };
		let solve: (token: string) => void;

		beforeEach(() => {
			api.render.mockReset();
			api.reset.mockReset();
			api.render.mockImplementation((_el: HTMLElement, opts: { callback: (t: string) => void }) => {
				solve = opts.callback;
				return 'widget-1';
			});
			window.turnstile = api;
			siteKey = 'site-key';
		});

		afterEach(() => {
			delete window.turnstile;
		});

		it('gates Submit on the token, sends it, and resets with the backend message after a 400', async () => {
			submitMock.mockResolvedValue({
				data: undefined,
				error: { detail: 'Bot verification failed. Please try again.' }
			});
			renderPage();
			const button = screen.getByRole('button', { name: 'Submit Questionnaire' });
			expect(button).toBeDisabled();
			await waitFor(() => expect(api.render).toHaveBeenCalled());
			solve('ts-tok');
			await waitFor(() => expect(button).toBeEnabled());
			await submit();

			await waitFor(() =>
				expect(submitMock).toHaveBeenCalledWith(
					expect.objectContaining({
						body: expect.objectContaining({ status: 'ready', turnstile_token: 'ts-tok' })
					})
				)
			);
			expect(await screen.findByText('Bot verification failed. Please try again.')).toBeVisible();
			await waitFor(() => expect(api.reset).toHaveBeenCalledTimes(1));
			expect(screen.getByRole('button', { name: 'Submit Questionnaire' })).toBeDisabled();
		});
	});
});
