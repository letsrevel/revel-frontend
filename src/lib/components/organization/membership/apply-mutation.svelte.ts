import * as m from '$lib/paraglide/messages.js';
import { createMutation, useQueryClient } from '@tanstack/svelte-query';
import { memembershipapplicationsApply } from '$lib/api/generated/sdk.gen';
import type {
	ApplyConflictSchema,
	ApplyResponseSchema,
	MembershipEligibilitySchema
} from '$lib/api/generated/types.gen';
import { authStore } from '$lib/stores/auth.svelte';
import { getMembershipStatusMessage } from '$lib/utils/membership-eligibility';
import { backendMessage } from '$lib/utils/api-error-detail';
import {
	isMembershipProfileBlock,
	type MembershipProfileBlock
} from '$lib/utils/membership-profile';
import {
	MY_MEMBERSHIPS_KEY,
	MY_SUBSCRIPTIONS_KEY,
	myOrgSubscriptionKey
} from '$lib/utils/subscription-cache';
import { invalidateAll } from '$app/navigation';

/** What one `/apply` call is about. Read at call time, so callers pass getters. */
export interface ApplyTarget {
	organizationSlug: string;
	tierId?: string | null;
	planId?: string | null;
}

/**
 * The membership `/apply` call, its error handling and its cache refreshes,
 * shared by `ApplyDialog` and the questionnaire page's one-click join (#1437).
 * Both surfaces must land in the same outcome states, so this is the only
 * place that knows how a 409 or a gate refusal reads.
 *
 * Call it during component initialisation (it uses `createMutation` and
 * `useQueryClient`).
 */
export function createApplyMutation(target: () => ApplyTarget) {
	const queryClient = useQueryClient();

	let errorMessage = $state<string | null>(null);
	let result = $state<ApplyResponseSchema | null>(null);
	/**
	 * The backend answers 409 (`ApplyConflictSchema`) instead of minting a junk
	 * application row, and the machine `reason_code` says why. `already_active_member`:
	 * the caller is already ACTIVE at the target tier. `awaiting_offline_payment`:
	 * the application was accepted and payment is outstanding. The eligibility
	 * verdict reports both and hides the Join CTA, so a 409 only ever lands on a
	 * stale verdict: a race backstop, not something a retry can fix. Any other or
	 * unparseable body falls back to "already a member".
	 */
	let alreadyMember = $state(false);
	/** The 409 flavour meaning "accepted, payment outstanding" — not a membership yet. */
	let conflictAwaitingPayment = $state(false);
	/**
	 * The org asks for a complete profile first (#1455): `/apply` answers 400 with
	 * the verdict and creates no row. Callers render `MembershipProfileStep` from
	 * it instead of a form-level error.
	 */
	let profileBlock = $state<MembershipProfileBlock | null>(null);

	// The 400 body is a union: a full eligibility verdict when a gate refused the
	// application, or a flat `{detail}` for everything else. `allowed` is the only
	// field the verdict has and the flat shape cannot, so it is the discriminator.
	function isEligibilityBody(error: unknown): error is MembershipEligibilitySchema {
		return (
			!!error &&
			typeof error === 'object' &&
			typeof (error as { allowed?: unknown }).allowed === 'boolean'
		);
	}

	// Classify a 409 body by its machine code only, never by the localized `detail`.
	// `reason_code` wins when present; `next_step` is only a fallback for bodies
	// that carry no reason code.
	function isAwaitingPaymentConflict(error: unknown): boolean {
		if (!error || typeof error !== 'object') return false;
		const body = error as Partial<ApplyConflictSchema>;
		if (body.reason_code !== undefined && body.reason_code !== null) {
			return body.reason_code === 'awaiting_offline_payment';
		}
		return body.next_step === 'wait_for_offline_payment';
	}

	const mutation = createMutation(() => ({
		mutationFn: async (notes: string): Promise<ApplyResponseSchema> => {
			errorMessage = null;
			profileBlock = null;
			const { organizationSlug, tierId = null, planId = null } = target();
			const trimmed = notes.trim();
			const res = await memembershipapplicationsApply({
				path: { slug: organizationSlug },
				// An empty note is no note: sending `''` would store a blank message
				// on the application. `tier_id` and `plan_id` are likewise omitted
				// rather than sent as null when the caller has neither, so the backend
				// keeps its org-default resolution for the legacy tier-less path.
				body: {
					tier_id: tierId ?? undefined,
					plan_id: planId ?? undefined,
					notes: trimmed || undefined
				},
				headers: { Authorization: `Bearer ${authStore.accessToken}` }
			});
			// hey-api resolves rather than throws — a missing payload is a failure
			// even when no error body came back.
			if (res.error || !res.data) {
				if (res.response?.status === 409) {
					// Terminal, and positive: there is nothing to apply for. Show the
					// outcome panel instead of a form-level error, so the user is not
					// invited to press a button that will keep 409ing.
					if (isAwaitingPaymentConflict(res.error)) {
						conflictAwaitingPayment = true;
						// Intentionally broader than the 200 wait verdict's refresh: the 409
						// carries no organization id, so the per-org subscription caches go by
						// their shared prefix rather than by a specific org key.
						queryClient.invalidateQueries({ queryKey: MY_MEMBERSHIPS_KEY });
						queryClient.invalidateQueries({ queryKey: ['me', 'org'] });
					} else {
						alreadyMember = true;
					}
					// Everything that let the Join CTA appear is provably stale: the
					// cached verdict…
					queryClient.invalidateQueries({
						queryKey: ['org', organizationSlug, 'join-eligibility']
					});
					// …and the server-rendered page behind the dialog (`isMember`,
					// member-only sections), same as an instant join.
					invalidateAll();
					throw new Error(backendMessage(res.error) ?? m['membershipApply.alreadyMemberTitle']());
				}
				if (isMembershipProfileBlock(res.error)) profileBlock = res.error;
				if (isEligibilityBody(res.error)) {
					// The refusal proves the CTA's cached verdict is stale, so refresh it
					// for the page behind the dialog.
					queryClient.invalidateQueries({
						queryKey: ['org', organizationSlug, 'join-eligibility']
					});
					throw new Error(getMembershipStatusMessage(res.error));
				}
				throw new Error(backendMessage(res.error) ?? m['membershipApply.error']());
			}
			return res.data;
		},
		onSuccess: (data: ApplyResponseSchema) => {
			const { organizationSlug } = target();
			result = data;
			// Any outcome moves the verdict on (join → waiting/member).
			queryClient.invalidateQueries({
				queryKey: ['org', organizationSlug, 'join-eligibility']
			});
			// The member's own application list now has a new (or moved) row —
			// refreshes the account page behind a re-apply; a no-op on the org page.
			queryClient.invalidateQueries({ queryKey: ['me', 'applications'] });
			// Only an instant membership changes what the server rendered for this
			// page (`isMember`, member-only sections).
			if (data.application.status === 'completed') {
				invalidateAll();
			}
			// Accepted, payment outstanding: the backend has (or is about to have)
			// held the member as awaiting payment, so the subscription the org page
			// and account hub cache is stale.
			if (data.eligibility.next_step === 'wait_for_offline_payment') {
				queryClient.invalidateQueries({ queryKey: MY_MEMBERSHIPS_KEY });
				queryClient.invalidateQueries({ queryKey: MY_SUBSCRIPTIONS_KEY });
				queryClient.invalidateQueries({
					queryKey: myOrgSubscriptionKey(data.application.organization_id)
				});
			}
		},
		onError: (err: Error) => {
			// The already-member outcome replaces the form with its own panel, so a
			// form-level alert would never be reachable.
			if (alreadyMember || conflictAwaitingPayment || profileBlock) return;
			errorMessage = err.message || m['membershipApply.error']();
		}
	}));

	const isBusy = $derived(mutation.isPending);
	const completed = $derived(result?.application.status === 'completed');
	/** Keyed on the verdict's `next_step`, never on localized text. */
	const awaitingPayment = $derived(
		conflictAwaitingPayment || result?.eligibility.next_step === 'wait_for_offline_payment'
	);
	/** Every terminal state replaces the form with a read-only panel. */
	const showOutcome = $derived(!!result || alreadyMember || conflictAwaitingPayment);
	const showMemberBadge = $derived(alreadyMember || completed);
	/** The heading of the outcome panel, in one precedence for every surface; null before an outcome. */
	const outcomeTitle = $derived.by((): string | null => {
		if (alreadyMember) return m['membershipApply.alreadyMemberTitle']();
		if (awaitingPayment) return m['membershipApply.awaitingPaymentTitle']();
		if (result) {
			return completed
				? m['membershipApply.completedTitle']()
				: m['membershipApply.pendingTitle']();
		}
		return null;
	});

	return {
		get errorMessage() {
			return errorMessage;
		},
		get result() {
			return result;
		},
		get alreadyMember() {
			return alreadyMember;
		},
		get profileBlock() {
			return profileBlock;
		},
		get isBusy() {
			return isBusy;
		},
		get completed() {
			return completed;
		},
		get awaitingPayment() {
			return awaitingPayment;
		},
		get showOutcome() {
			return showOutcome;
		},
		get showMemberBadge() {
			return showMemberBadge;
		},
		get outcomeTitle() {
			return outcomeTitle;
		},
		/** Sends the application. A second call while one is in flight is ignored. */
		apply(notes = ''): void {
			if (mutation.isPending) return;
			mutation.mutate(notes);
		},
		/** Back to a blank form (the dialog calls this on every open). */
		reset(): void {
			errorMessage = null;
			result = null;
			alreadyMember = false;
			conflictAwaitingPayment = false;
			profileBlock = null;
		}
	};
}

export type ApplyMutation = ReturnType<typeof createApplyMutation>;
