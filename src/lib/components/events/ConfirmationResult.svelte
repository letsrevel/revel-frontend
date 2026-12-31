<script lang="ts">
	import { onMount } from 'svelte';
	import * as m from '$lib/paraglide/messages.js';
	import { Button } from '$lib/components/ui/button';
	import { Alert, AlertDescription } from '$lib/components/ui/alert';
	import { CheckCircle2, Info, XCircle, Loader2 } from '@lucide/svelte';
	import { eventpublicdiscoveryConfirmGuestAction } from '$lib/api';
	import { clearGuestHoldToken } from '$lib/utils/guest-hold';
	import { handleGuestAttendanceError } from '$lib/utils/guestAttendance';
	import { isGuestActionError } from '$lib/utils/api-error-detail';
	import { loginHref } from '$lib/utils/safe-redirect';
	import { apiErrorText } from '$lib/day-member/person';
	import { createCheckoutSession, CheckoutSessionError } from '$lib/utils/checkout-session';
	import { isEligibilityRefusal } from '$lib/utils/eligibility';
	import { isDayMemberRefusal, type DayMemberRefusal } from './day-member-refusal';
	import { summarizeConfirmedTickets, type TierBreakdownEntry } from './confirmation-tickets';

	interface Props {
		token: string;
	}

	type ConfirmAnswer = NonNullable<
		Awaited<ReturnType<typeof eventpublicdiscoveryConfirmGuestAction>>['data']
	>;

	const { token }: Props = $props();

	// State
	let isLoading = $state(true);
	let paymentStarting = $state(false);
	let result = $state<{
		success: boolean;
		eventId?: string;
		type?: 'rsvp' | 'ticket';
		rsvpStatus?: 'yes' | 'no' | 'maybe';
		ticketId?: string;
		ticketCount?: number;
		tierBreakdown?: TierBreakdownEntry[];
		error?: string;
		/** The same link fails again: offer no retry. */
		final?: boolean;
		/** The link is used up, only the payment is left to start. */
		payment?: { reservationId: string };
		/** The event whose questions the guest has to answer first. */
		questionnaireEventId?: string;
		/** The guest has a full account now, which buys after a login. */
		accountExists?: boolean;
		/** Not a failure, and nothing is left to do here: `used` link, or a payment on its way. */
		notice?: 'used' | 'payment';
		/** The guest can have paid already: never say that the payment did not start. */
		paymentUnknown?: boolean;
	}>({ success: false });

	const notice = $derived.by(() => {
		if (result.notice === 'used') {
			return {
				title: m['confirmationResult.alreadyConfirmedTitle'](),
				body: m['confirmationResult.alreadyConfirmedBody']()
			};
		}
		if (result.notice === 'payment') {
			return {
				title: m['confirmationResult.paymentUnknownTitle'](),
				body: m['confirmationResult.paymentUnknownBody']()
			};
		}
		return null;
	});
	const failureTitle = $derived.by(() => {
		if (result.paymentUnknown) return m['confirmationResult.paymentUnknownTitle']();
		if (result.payment) return m['confirmationResult.paymentFailedTitle']();
		return m['confirmationResult.confirmationFailed']();
	});

	// Auto-trigger confirmation on mount
	onMount(async () => {
		await confirmAction();
	});

	/**
	 * The request already checked the cart itself. So here these two codes are
	 * about a ticket that the guest has, not about a missing name or a repeated email.
	 */
	function refusalReason(code: string): string {
		if (code === 'day_member_required') return m['dayMember.ownTicketHeldHint']();
		if (code === 'day_member_duplicate') return m['dayMember.errorDuplicateHeld']();
		return apiErrorText(code) ?? '';
	}

	/** The people were stored with the link, so only a daily limit can pass later. */
	function personRefusal({ code, index }: DayMemberRefusal): typeof result {
		const final = code !== 'day_member_limit';
		const reason = refusalReason(code);
		// `day_member_required` is about the guest's own ticket: it names no other person.
		const place =
			typeof index === 'number' && code !== 'day_member_required'
				? m['dayMember.personNumber']({ number: index + 1 })
				: null;
		const error = place ? `${place}: ${reason}` : reason;
		return {
			success: false,
			final,
			error: final ? `${error} ${m['dayMember.startAgain']()}` : error
		};
	}

	/** `replace`, so that "Back" from the payment does not open the used link again. */
	function goToPayment(url: string): void {
		paymentStarting = true;
		window.location.replace(url);
	}

	/** Only the session call: the server gives the same session for the same reservation. */
	async function startPayment(reservationId: string): Promise<void> {
		isLoading = true;
		paymentStarting = true;

		try {
			goToPayment(await createCheckoutSession('guest', reservationId));
		} catch (error) {
			paymentStarting = false;
			if (error instanceof CheckoutSessionError && error.expired) {
				await askAgain(reservationId);
			} else {
				// A failed retry does not make an unclear payment clear.
				const paymentUnknown = result.paymentUnknown;
				result = {
					success: false,
					payment: { reservationId },
					paymentUnknown,
					error: paymentUnknown
						? m['confirmationResult.paymentCheckFailed']()
						: m['serverErrors.public.unexpectedErrorRetry']()
				};
			}
		}
		// The loading state stays until the browser leaves for the payment.
		if (!paymentStarting) isLoading = false;
	}

	/**
	 * A 404 of the session call: the reservation ended, or it is PAID already (in
	 * another tab, or just now). Only the link knows which. Ask it once, and never
	 * tell a guest who can have paid to order again.
	 */
	async function askAgain(reservationId: string): Promise<void> {
		try {
			const { data, error, response } = await sendConfirmation();
			if (data) {
				// Still the same reservation, but it takes no payment: one is on its way.
				if (applyConfirmed(data)) result = { success: false, notice: 'payment' };
				return;
			}
			// Other refusals can say "start again", which is wrong for a guest who paid.
			if (response?.status === 401 || isGuestActionError(error)) {
				result = refusalResult(error, response?.status);
				return;
			}
		} catch {
			// No usable answer, as for a 5xx: the text below.
		}
		result = {
			success: false,
			payment: { reservationId },
			paymentUnknown: true,
			error: m['confirmationResult.paymentCheckFailed']()
		};
	}

	function sendConfirmation() {
		return eventpublicdiscoveryConfirmGuestAction({ body: { token } });
	}

	/**
	 * The client does not throw on non-2xx: rejections (403 tier rule, 400
	 * eligibility, expired/used token, seat errors) arrive as `response.error`
	 * with `data` undefined. The error mapper gets the raw payload, so that its
	 * detail/reason is localized instead of masked by the generic no-data message.
	 */
	function refusalResult(error: unknown, status: number | undefined): typeof result {
		if (isDayMemberRefusal(error)) return personRefusal(error);
		if (isGuestActionError(error)) {
			// The API text as it is: the mapper below replaces texts by their English words.
			return {
				success: false,
				final: true,
				error: error.detail,
				accountExists: error.code === 'guest_account_exists'
			};
		}
		// Only a used link gives a 401. Its text is translated, so do not match it.
		if (status === 401) return { success: false, notice: 'used' };
		return {
			success: false,
			error: handleGuestAttendanceError(error),
			questionnaireEventId:
				isEligibilityRefusal(error) && error.next_step === 'complete_questionnaire'
					? error.event_id
					: undefined
		};
	}

	/**
	 * Show a 2xx answer, or return the reservation that is still to pay: then
	 * nothing is shown yet.
	 */
	function applyConfirmed(data: ConfirmAnswer): string | null {
		// The guest's holds were consumed by this confirmation (#1072).
		clearGuestHoldToken();

		// RSVP answers have a 'status' of "yes" | "no" | "maybe". A ticket
		// confirmation is always a BatchCheckoutResponse with a 'tickets' array.
		const isRsvp =
			'status' in data &&
			typeof data.status === 'string' &&
			['yes', 'no', 'maybe'].includes(data.status);

		// Before the tickets: an unpaid answer can list tickets too.
		const checkoutUrl = 'checkout_url' in data ? data.checkout_url : undefined;
		const requiresPayment = 'requires_payment' in data && data.requires_payment === true;

		if (!isRsvp && (checkoutUrl || requiresPayment)) {
			if (checkoutUrl) {
				goToPayment(checkoutUrl);
				return null;
			}
			if ('reservation_id' in data && data.reservation_id) return data.reservation_id;
			throw new Error(m['confirmationResult.invalidResponse']());
		}
		if (isRsvp) {
			result = {
				success: true,
				eventId: 'event_id' in data ? data.event_id : undefined,
				type: 'rsvp',
				rsvpStatus: data.status as 'yes' | 'no' | 'maybe'
			};
			return null;
		}
		if ('tickets' in data && Array.isArray(data.tickets) && data.tickets.length > 0) {
			// The cart can mint tickets across multiple tiers in one confirmation.
			const summary = summarizeConfirmedTickets(data.tickets);
			result = {
				success: true,
				eventId: summary.eventId,
				type: 'ticket',
				ticketId: summary.ticketId,
				ticketCount: summary.count,
				tierBreakdown: summary.tierBreakdown
			};
			return null;
		}
		throw new Error(m['confirmationResult.invalidResponse']());
	}

	async function confirmAction() {
		isLoading = true;

		try {
			const response = await sendConfirmation();
			if (response.error) {
				result = refusalResult(response.error, response.response?.status);
				return;
			}
			if (!response.data) throw new Error(m['confirmationResult.invalidResponse']());
			const reservationId = applyConfirmed(response.data);
			if (reservationId) await startPayment(reservationId);
		} catch (error) {
			result = {
				success: false,
				error: handleGuestAttendanceError(error)
			};
		} finally {
			// The loading state stays until the browser leaves for the payment.
			if (!paymentStarting) isLoading = false;
		}
	}

	function handleRetry() {
		if (result.payment) {
			startPayment(result.payment.reservationId);
		} else {
			confirmAction();
		}
	}

	function handleNavigateToEvent() {
		if (!result.eventId) return;

		// Build URL with query params to trigger success message on event page
		let url = `/events/${result.eventId}`;
		// eslint-disable-next-line svelte/prefer-svelte-reactivity -- not reactive state: local URL builder, mutated synchronously then discarded via window.location.href
		const params = new URLSearchParams();

		if (result.type === 'rsvp' && result.rsvpStatus) {
			params.set('rsvp', result.rsvpStatus);
		} else if (result.type === 'ticket' && result.ticketId) {
			params.set('ticket_id', result.ticketId);
		}

		const queryString = params.toString();
		if (queryString) {
			url += `?${queryString}`;
		}

		window.location.href = url;
	}
</script>

<div class="mx-auto max-w-lg space-y-6 py-12">
	<!-- Always in the page, so that the change of its text is announced. -->
	<div class="sr-only" role="status">
		{#if paymentStarting}
			{m['confirmationResult.paymentStarting']()}
		{:else if notice}
			{notice.title}. {notice.body}
		{/if}
	</div>

	{#if isLoading}
		<!-- Loading State -->
		<div class="flex flex-col items-center justify-center space-y-4 text-center">
			<div class="relative">
				<Loader2 class="h-16 w-16 animate-spin text-primary" aria-hidden="true" />
			</div>
			<div class="space-y-2">
				{#if paymentStarting}
					<h1 class="text-2xl font-extrabold">{m['confirmationResult.paymentStarting']()}</h1>
				{:else}
					<h1 class="text-2xl font-extrabold">
						{m['guest_attendance.confirmation_processing']()}
					</h1>
					<p class="text-muted-foreground">
						{m['guest_attendance.confirmation_wait']()}
					</p>
				{/if}
			</div>
		</div>
	{:else if result.success}
		<!-- Success State -->
		<div class="flex flex-col items-center justify-center space-y-6 text-center">
			<div class="rounded-full bg-primary/10 p-6">
				<CheckCircle2 class="h-16 w-16 text-primary" aria-hidden="true" />
			</div>

			<div class="space-y-3">
				<h1 class="text-3xl font-black leading-[1.12] sm:text-4xl">
					{result.type === 'rsvp'
						? m['guest_attendance.rsvp_confirmed_title']()
						: m['guest_attendance.ticket_confirmed_title']()}
				</h1>
				<p class="text-lg text-muted-foreground">
					{result.type === 'rsvp'
						? m['guest_attendance.rsvp_confirmed_body']()
						: m['guest_attendance.ticket_confirmed_body']()}
				</p>
				{#if result.type === 'ticket' && result.ticketCount !== undefined}
					<p class="font-semibold">
						{m['cartSheet.confirmedTicketCount']({ count: result.ticketCount })}
					</p>
					{#if result.tierBreakdown && result.tierBreakdown.length > 1}
						<ul class="space-y-1 text-sm text-muted-foreground">
							{#each result.tierBreakdown as entry, index (index)}
								<li>{m['cart.ticketCount']({ count: entry.count })} · {entry.tierName}</li>
							{/each}
						</ul>
					{/if}
				{/if}
			</div>

			{#if result.eventId}
				<Button size="lg" onclick={handleNavigateToEvent} class="mt-4">
					{m['guest_attendance.view_event']()}
				</Button>
			{:else}
				<Button size="lg" onclick={() => (window.location.href = '/')} class="mt-4">
					{m['guest_attendance.common_goToHomepage']()}
				</Button>
			{/if}

			<!-- Success message for screen readers -->
			<div class="sr-only" role="status" aria-live="polite">
				{result.type === 'rsvp'
					? m['guest_attendance.rsvp_confirmed_title']()
					: m['guest_attendance.ticket_confirmed_title']()}
			</div>
		</div>
	{:else if notice}
		<div class="flex flex-col items-center justify-center space-y-6 text-center">
			<div class="rounded-full bg-muted p-6">
				<Info class="h-16 w-16 text-muted-foreground" aria-hidden="true" />
			</div>
			<div class="space-y-3">
				<h1 class="text-3xl font-black leading-[1.12] sm:text-4xl">
					{notice.title}
				</h1>
				<p class="text-lg text-muted-foreground">
					{notice.body}
				</p>
			</div>
			<Button size="lg" onclick={() => (window.location.href = '/')}>
				{m['guest_attendance.common_goToHomepage']()}
			</Button>
		</div>
	{:else}
		<!-- Error State -->
		<div class="flex flex-col items-center justify-center space-y-6 text-center">
			<div class="rounded-full bg-destructive/10 p-6">
				<XCircle class="h-16 w-16 text-destructive" aria-hidden="true" />
			</div>

			<div class="space-y-3">
				<h1 class="text-3xl font-black leading-[1.12] sm:text-4xl">
					{failureTitle}
				</h1>
				<Alert variant="destructive" class="text-left">
					<AlertDescription>
						{result.error || m['guest_attendance.network_error']()}
					</AlertDescription>
				</Alert>
			</div>

			<div class="flex flex-col gap-3 sm:flex-row">
				{#if result.questionnaireEventId}
					<!-- Neutral: only the event page knows if guests can answer the questions there. -->
					<Button href="/events/{result.questionnaireEventId}" class="min-h-11">
						{m['guest_attendance.view_event']()}
					</Button>
				{/if}
				{#if result.accountExists}
					<!-- No returnUrl: this page holds the token, and the link cannot be used after a login. -->
					<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- loginHref resolves -->
					<Button href={loginHref()} class="min-h-11">{m['guestQuestionnaire.logIn']()}</Button>
				{/if}
				{#if !result.final}
					<Button variant="outline" onclick={handleRetry} class="min-h-11">
						{m['guest_attendance.retry']()}
					</Button>
				{/if}
				<Button onclick={() => (window.location.href = '/')} class="min-h-11">
					{m['guest_attendance.common_goToHomepage']()}
				</Button>
			</div>

			<!-- Error message for screen readers -->
			<div class="sr-only" role="alert" aria-live="assertive">
				{result.payment
					? `${failureTitle}. ${result.error ?? ''}`
					: m['confirmationResult.confirmationFailedSr']({ error: result.error ?? '' })}
			</div>
		</div>
	{/if}
</div>
