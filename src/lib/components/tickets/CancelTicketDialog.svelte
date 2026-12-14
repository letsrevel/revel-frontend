<script lang="ts">
	import * as m from '$lib/paraglide/messages.js';
	import { formatDateTime } from '$lib/utils/date';
	import { createMutation, createQuery, useQueryClient } from '@tanstack/svelte-query';
	import {
		eventpublicticketsCancellationPreview,
		eventpublicticketsCancelMyTicket
	} from '$lib/api/generated/sdk.gen';
	import type {
		CancellationBlockReason,
		CancellationPreviewSchema,
		PaymentMethod,
		RefundWindowSchema,
		TicketCancellationResponseSchema
	} from '$lib/api/generated/types.gen';
	import {
		Dialog,
		DialogContent,
		DialogDescription,
		DialogFooter,
		DialogHeader,
		DialogTitle
	} from '$lib/components/ui/dialog';
	import { Button } from '$lib/components/ui/button';
	import { Label } from '$lib/components/ui/label';
	import { Textarea } from '$lib/components/ui/textarea';
	import { Alert, AlertDescription, AlertTitle } from '$lib/components/ui/alert';
	import { authStore } from '$lib/stores/auth.svelte';
	import { formatPrice } from '$lib/utils/format';
	import { extractErrorMessage } from '$lib/utils/errors';
	import { Loader2, AlertTriangle, X, CheckCircle2 } from '@lucide/svelte';
	import { toast } from 'svelte-sonner';

	interface Props {
		open: boolean;
		ticketId: string;
		/** Called once cancellation succeeds. Parent should refresh ticket lists. */
		onCancelled?: (response: TicketCancellationResponseSchema) => void;
		/** Size of the ticket's group (tier.people_per_ticket) when it belongs to one, else null. */
		groupSize?: number | null;
	}

	let { open = $bindable(), ticketId, onCancelled, groupSize = null }: Props = $props();

	const BLOCK_REASONS: readonly CancellationBlockReason[] = [
		'already_cancelled',
		'checked_in',
		'event_started',
		'not_permitted',
		'past_deadline',
		'not_owner',
		'part_of_series_pass'
	];

	/**
	 * Read the 409's stable `code` off an unknown error body. Validated against
	 * the enum rather than cast, so an unrecognised code falls through to the
	 * generic path instead of reaching `reasonLabel` as a bogus key.
	 */
	function readBlockReason(error: unknown): CancellationBlockReason | null {
		if (!error || typeof error !== 'object' || !('code' in error)) return null;
		const code = (error as { code: unknown }).code;
		return BLOCK_REASONS.find((reason) => reason === code) ?? null;
	}

	const accessToken = $derived(authStore.accessToken);
	const queryClient = useQueryClient();

	let reason = $state('');

	// Reset state every time the dialog opens
	$effect(() => {
		if (open) {
			reason = '';
		}
	});

	const previewQuery = createQuery<CancellationPreviewSchema>(() => ({
		queryKey: ['ticket-cancellation-preview', ticketId],
		queryFn: async () => {
			const response = await eventpublicticketsCancellationPreview({
				path: { ticket_id: ticketId },
				headers: { Authorization: `Bearer ${accessToken}` }
			});
			if (response.error || !response.data) {
				throw new Error(extractErrorMessage(response.error) || 'preview-failed');
			}
			return response.data;
		},
		enabled: open && !!accessToken && !!ticketId,
		// Always refetch when reopening — refund window may have shifted
		staleTime: 0,
		retry: false
	}));

	const cancelMutation = createMutation(() => ({
		mutationFn: async () => {
			const trimmed = reason.trim();
			const response = await eventpublicticketsCancelMyTicket({
				path: { ticket_id: ticketId },
				headers: { Authorization: `Bearer ${accessToken}` },
				body: trimmed ? { reason: trimmed } : null
			});
			if (response.error) {
				// This endpoint's 403/502 are among the TWELVE `ResponseMessage`
				// declarations backend #824 did not audit (tracked in backend #826),
				// so its declared type is not trustworthy — probe the body rather than
				// casting it into a shape the spec merely claims.
				const blockCode = readBlockReason(response.error);
				// 409: stable block reason → re-render the dialog with the localized copy.
				if (blockCode) {
					throw new Error(`code:${blockCode}`);
				}
				// 502: Stripe refund couldn't be issued. Detect by HTTP status, not prose,
				// so the toast is right even if the backend message changes/localizes.
				if (response.response?.status === 502) {
					throw new Error('stripe-502');
				}
				throw new Error(extractErrorMessage(response.error) || 'cancel-failed');
			}
			if (!response.data) throw new Error('cancel-failed');
			return response.data;
		},
		onSuccess: (data) => {
			const refundAmt = parseFloat(data.refund_amount || '0');
			const formattedRefund = formatPrice(data.refund_amount, data.currency, '');
			let message = m['cancelTicket.successNoRefund']();
			if (refundAmt > 0 && formattedRefund) {
				message =
					data.refund_status === 'pending'
						? m['cancelTicket.successPendingRefund']({ amount: formattedRefund })
						: m['cancelTicket.successWithRefund']({ amount: formattedRefund });
			}
			toast.success(m['cancelTicket.successTitle'](), { description: message, duration: 6000 });
			queryClient.invalidateQueries({ queryKey: ['dashboard-tickets'] });
			queryClient.invalidateQueries({ queryKey: ['ticket-cancellation-preview', ticketId] });
			open = false;
			onCancelled?.(data);
		},
		onError: (err: Error) => {
			const msg = err.message || '';
			if (msg === 'stripe-502') {
				toast.error(m['cancelTicket.errorStripe'](), { duration: 6000 });
				return;
			}
			// Mapped block reason → render in dialog instead of toast.
			if (msg.startsWith('code:')) {
				return;
			}
			toast.error(m['cancelTicket.errorGeneric'](), {
				description: extractErrorMessage(err) || undefined,
				duration: 6000
			});
		}
	}));

	const preview = $derived(previewQuery.data);
	// Read both properties unconditionally so TanStack tracks them both —
	// `||` short-circuiting would leave `isFetching` untracked while
	// `isLoading` is true (tracked-properties notification gotcha).
	const isLoadingPreview = $derived.by(() => {
		const loading = previewQuery.isLoading;
		const fetching = previewQuery.isFetching;
		return loading || fetching;
	});

	// If cancel mutation returned a 409 with stable code, surface it.
	const blockedCode = $derived.by<CancellationBlockReason | null>(() => {
		if (preview && !preview.can_cancel && preview.reason) return preview.reason;
		const err = cancelMutation.error;
		if (err && err.message.startsWith('code:')) {
			// Re-validate rather than cast: the `code:` prefix is our own encoding,
			// but the suffix originates in an untyped error body.
			return BLOCK_REASONS.find((reason) => reason === err.message.slice(5)) ?? null;
		}
		return null;
	});

	const refundAmountNum = $derived.by(() => {
		if (!preview?.refund_amount) return 0;
		return parseFloat(preview.refund_amount);
	});

	const flatFeeNum = $derived.by(() => {
		if (!preview?.flat_fee) return 0;
		return parseFloat(preview.flat_fee);
	});

	function formatDeadline(iso: string | null | undefined): string {
		if (!iso) return m['cancelTicket.deadlineNoDeadline']();
		return formatDateTime(iso);
	}

	function paymentMethodNote(method: PaymentMethod | undefined, hasRefund: boolean): string | null {
		if (!method) return null;
		switch (method) {
			// online/offline notes describe how a refund is delivered — they
			// contradict a "No refund" quote, so suppress them when there's nothing
			// to refund (see issue #397).
			case 'online':
				return hasRefund ? m['cancelTicket.paymentMethodOnline']() : null;
			case 'offline':
				return hasRefund ? m['cancelTicket.paymentMethodOffline']() : null;
			case 'at_the_door':
				return m['cancelTicket.paymentMethodAtTheDoor']();
			default:
				return null;
		}
	}

	function reasonLabel(code: CancellationBlockReason): string {
		const map = {
			already_cancelled: m['cancelTicket.reason.already_cancelled'](),
			checked_in: m['cancelTicket.reason.checked_in'](),
			event_started: m['cancelTicket.reason.event_started'](),
			not_permitted: m['cancelTicket.reason.not_permitted'](),
			past_deadline: m['cancelTicket.reason.past_deadline'](),
			not_owner: m['cancelTicket.reason.not_owner'](),
			part_of_series_pass: m['cancelTicket.reason.part_of_series_pass']()
		} as const;
		return map[code];
	}

	// Future windows: those with effective_until > now (the "current" window
	// is implicit in preview.refund_amount + preview.deadline, so we list
	// remaining windows so users see what they'll lose by waiting).
	const upcomingWindows = $derived.by((): RefundWindowSchema[] => {
		if (!preview?.windows || preview.windows.length === 0) return [];
		const now = new Date().getTime();
		return preview.windows.filter((w) => new Date(w.effective_until).getTime() > now);
	});

	// The most recent window that has already closed. When the quote is 0, the
	// upcoming-windows list is empty and "No refund" looks like a bug; this lets
	// us explain *why* — the last refund bracket has expired (issue #397).
	const lastExpiredWindow = $derived.by((): RefundWindowSchema | null => {
		if (!preview?.windows || preview.windows.length === 0) return null;
		const now = new Date().getTime();
		const past = preview.windows.filter((w) => new Date(w.effective_until).getTime() <= now);
		if (past.length === 0) return null;
		return past.reduce((latest, w) =>
			new Date(w.effective_until).getTime() > new Date(latest.effective_until).getTime()
				? w
				: latest
		);
	});

	// Show the "last window has passed" explanation only when there's genuinely
	// nothing to refund on a paid ticket and we have an expired window to point to.
	const showExpiredWindowNote = $derived(
		!!preview &&
			refundAmountNum === 0 &&
			preview.payment_method !== 'free' &&
			lastExpiredWindow !== null
	);

	const isFreeTicket = $derived(preview?.payment_method === 'free');

	function handleClose(): void {
		if (cancelMutation.isPending) return;
		open = false;
	}
</script>

<Dialog bind:open>
	<DialogContent
		class="max-h-[90vh] max-w-md overflow-y-auto"
		escapeKeydownBehavior={cancelMutation.isPending ? 'ignore' : 'close'}
		interactOutsideBehavior={cancelMutation.isPending ? 'ignore' : 'close'}
	>
		<DialogHeader>
			<DialogTitle class="flex items-center gap-2">
				<X class="h-5 w-5 text-destructive" aria-hidden="true" />
				{m['cancelTicket.dialogTitle']()}
			</DialogTitle>
			<DialogDescription>
				{isFreeTicket
					? m['cancelTicket.dialogDescriptionFree']()
					: m['cancelTicket.dialogDescription']()}
			</DialogDescription>
		</DialogHeader>

		{#if isLoadingPreview && !preview}
			<div class="flex items-center justify-center gap-3 py-8 text-sm text-muted-foreground">
				<Loader2 class="h-5 w-5 animate-spin" aria-hidden="true" />
				{m['cancelTicket.loadingPreview']()}
			</div>
		{:else if previewQuery.isError && !preview}
			<Alert variant="destructive">
				<AlertTriangle class="h-4 w-4" aria-hidden="true" />
				<AlertDescription>{m['cancelTicket.loadingError']()}</AlertDescription>
			</Alert>
			<DialogFooter>
				<Button variant="outline" onclick={handleClose}>{m['cancelTicket.close']()}</Button>
				<Button onclick={() => previewQuery.refetch()}>{m['cancelTicket.retry']()}</Button>
			</DialogFooter>
		{:else if blockedCode}
			<Alert variant="destructive">
				<AlertTriangle class="h-4 w-4" aria-hidden="true" />
				<AlertTitle>{m['cancelTicket.blockedTitle']()}</AlertTitle>
				<AlertDescription>{reasonLabel(blockedCode)}</AlertDescription>
			</Alert>
			<DialogFooter>
				<Button variant="outline" onclick={handleClose}>{m['cancelTicket.close']()}</Button>
			</DialogFooter>
		{:else if preview}
			<div class="space-y-4">
				{#if groupSize}
					<Alert data-testid="group-cancel-notice">
						<AlertTriangle class="h-4 w-4" aria-hidden="true" />
						<AlertDescription>
							{m['groupTickets.tickets.cancelWholeGroup']({ count: groupSize })}
						</AlertDescription>
					</Alert>
				{/if}
				<!-- Refund summary card (free tickets: deadline only, no refund talk) -->
				{#if !isFreeTicket || preview.deadline}
					<div class="rounded-lg border border-border bg-muted/30 p-4" data-testid="refund-summary">
						{#if !isFreeTicket}
							<div class="text-xs uppercase tracking-wide text-muted-foreground">
								{m['cancelTicket.refundLabel']()}
							</div>
							<div class="mt-1 flex items-baseline gap-2">
								{#if refundAmountNum > 0}
									<span class="text-3xl font-bold text-foreground">
										{formatPrice(preview.refund_amount, preview.currency, '')}
									</span>
								{:else}
									<span class="text-3xl font-bold text-foreground">
										{m['cancelTicket.refundNoRefundShort']()}
									</span>
								{/if}
							</div>

							{#if groupSize}
								<p class="mt-2 text-xs text-muted-foreground">
									{m['groupTickets.tickets.refundWholeGroup']()}
								</p>
							{/if}

							{#if flatFeeNum > 0 && refundAmountNum > 0}
								<p class="mt-2 text-xs text-muted-foreground">
									{m['cancelTicket.refundFlatFeeNote']({
										fee: formatPrice(preview.flat_fee, preview.currency, '')
									})}
								</p>
							{/if}

							{#if showExpiredWindowNote && lastExpiredWindow}
								<p class="mt-2 text-xs text-muted-foreground">
									{m['cancelTicket.refundExpiredWindow']({
										pct: lastExpiredWindow.refund_percentage,
										deadline: formatDeadline(lastExpiredWindow.effective_until)
									})}
								</p>
							{/if}
						{/if}

						{#if preview.deadline}
							<p class="text-xs text-muted-foreground" class:mt-3={!isFreeTicket}>
								<span class="font-medium">{m['cancelTicket.deadlineLabel']()}:</span>
								{formatDeadline(preview.deadline)}
							</p>
						{/if}

						{#if !isFreeTicket && paymentMethodNote(preview.payment_method, refundAmountNum > 0)}
							<p class="mt-3 text-xs text-muted-foreground">
								{paymentMethodNote(preview.payment_method, refundAmountNum > 0)}
							</p>
						{/if}
					</div>
				{/if}

				<!-- Upcoming refund windows -->
				{#if upcomingWindows.length > 0}
					<details class="rounded-md border border-border bg-background p-3 text-sm">
						<summary class="cursor-pointer font-medium">
							{m['cancelTicket.refundScheduleTitle']()}
						</summary>
						<p class="mt-2 text-xs text-muted-foreground">
							{m['cancelTicket.refundScheduleHint']()}
						</p>
						<ul class="mt-2 space-y-1 text-xs">
							{#each upcomingWindows as win (win.effective_until)}
								<li class="flex items-baseline justify-between gap-2 text-muted-foreground">
									<span>
										{m['cancelTicket.refundScheduleRow']({
											pct: win.refund_percentage,
											deadline: formatDeadline(win.effective_until)
										})}
									</span>
									<span class="tabular-nums">
										{m['cancelTicket.refundScheduleAmount']({
											amount: formatPrice(win.refund_amount, preview.currency, '')
										})}
									</span>
								</li>
							{/each}
						</ul>
					</details>
				{/if}

				<!-- Reason textarea -->
				<div>
					<Label for="cancel-reason">{m['cancelTicket.reasonLabel']()}</Label>
					<Textarea
						id="cancel-reason"
						bind:value={reason}
						maxlength={500}
						rows={3}
						placeholder={m['cancelTicket.reasonPlaceholder']()}
						disabled={cancelMutation.isPending}
					/>
					<p class="mt-1 text-xs text-muted-foreground">{m['cancelTicket.reasonHelp']()}</p>
				</div>
			</div>

			<DialogFooter class="gap-2">
				<Button variant="outline" onclick={handleClose} disabled={cancelMutation.isPending}>
					{m['cancelTicket.keepButton']()}
				</Button>
				<Button
					variant="destructive"
					onclick={() => cancelMutation.mutate()}
					disabled={cancelMutation.isPending}
				>
					{#if cancelMutation.isPending}
						<Loader2 class="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
						{m['cancelTicket.cancelling']()}
					{:else}
						<CheckCircle2 class="mr-2 h-4 w-4" aria-hidden="true" />
						{m['cancelTicket.confirmButton']()}
					{/if}
				</Button>
			</DialogFooter>
		{/if}
	</DialogContent>
</Dialog>
