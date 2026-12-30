<script lang="ts">
	import * as m from '$lib/paraglide/messages.js';
	import type { SeriesPassSchema, HeldSeriesPassAdminSchema } from '$lib/api/generated/types.gen';
	import {
		seriespassadminListSeriesPassHolders,
		seriespassadminConfirmSeriesPassPayment,
		seriespassadminCancelSeriesPass
	} from '$lib/api';
	import { seriesPassQueryKeys, invalidateAdminPasses } from '$lib/queries/series-passes';
	import { createQuery, createMutation, useQueryClient } from '@tanstack/svelte-query';
	import { onDestroy } from 'svelte';
	import {
		bannedHolderMessage,
		warnBannedHolder
	} from '$lib/components/tickets/banned-holder-warning';
	import {
		Dialog,
		DialogContent,
		DialogHeader,
		DialogTitle,
		DialogDescription
	} from '$lib/components/ui/dialog';
	import { Button } from '$lib/components/ui/button';
	import { Input } from '$lib/components/ui/input';
	import { Label } from '$lib/components/ui/label';
	import TicketStatusBadge from '$lib/components/tickets/TicketStatusBadge.svelte';
	import ToneTile from '$lib/components/common/ToneTile.svelte';
	import ConfirmDialog from '$lib/components/common/ConfirmDialog.svelte';
	import LoadError from '$lib/components/common/LoadError.svelte';
	import { LoadRetry } from '$lib/components/common/load-retry.svelte';
	import SearchInput from '$lib/components/events/filters/SearchInput.svelte';
	import { formatPrice } from '$lib/utils/format';
	import { formatDate } from '$lib/utils/date';
	import { extractErrorMessage } from '$lib/utils/errors';
	import { heldPassHolderDisplay, isErasedHolder } from '$lib/utils/user-display';
	import ErasedHolderBadge from '$lib/components/common/ErasedHolderBadge.svelte';
	import { Loader2, TriangleAlert } from '@lucide/svelte';
	import { toast } from 'svelte-sonner';

	interface Props {
		seriesId: string;
		pass: SeriesPassSchema;
		accessToken: string | null;
		/** Named in the banned warning. */
		organizationName?: string | null;
		onClose: () => void;
	}

	const { seriesId, pass, accessToken, organizationName, onClose }: Props = $props();

	const queryClient = useQueryClient();
	const passId = $derived(pass.id ?? '');
	const bannedMessage = $derived(bannedHolderMessage('passPayment', organizationName));

	let debouncedSearch = $state('');
	let currentPage = $state(1);

	function handleSearch(value: string) {
		debouncedSearch = value;
		currentPage = 1;
	}

	const PAGE_SIZE = 20;

	const holdersQuery = createQuery(() => ({
		queryKey: seriesPassQueryKeys.holders(seriesId, passId, {
			page: currentPage,
			search: debouncedSearch
		}),
		queryFn: async () => {
			const response = await seriespassadminListSeriesPassHolders({
				path: { series_id: seriesId, pass_id: passId },
				query: {
					page: currentPage,
					page_size: PAGE_SIZE,
					search: debouncedSearch || undefined
				},
				headers: { Authorization: `Bearer ${accessToken}` }
			});
			if (response.error || !response.data) {
				throw new Error('Failed to load pass holders');
			}
			return response.data;
		},
		enabled: !!accessToken && !!passId
	}));

	// No focus target: the dialog's focus trap keeps the focus inside when the button goes.
	const holdersLoad = new LoadRetry(() => holdersQuery);

	const holders = $derived(holdersQuery.data?.results ?? []);
	const totalCount = $derived(holdersQuery.data?.count ?? 0);
	const totalPages = $derived(Math.max(1, Math.ceil(totalCount / PAGE_SIZE)));

	// Confirm offline payment
	let holderToConfirm = $state<HeldSeriesPassAdminSchema | null>(null);

	// Passes confirmed here whose holder is banned: each warning stays until the dialog
	// closes or staff cancel that pass.
	let bannedHolders = $state<{ id: string; name: string; message: string }[]>([]);
	const DIALOG_EXIT_MS = 200;
	let closed = false;
	onDestroy(() => (closed = true));

	async function showBannedHolder(id: string, name: string, message: string): Promise<void> {
		// Close the confirm dialog first, and let its exit animation end: an alert raised
		// behind a modal may not be announced.
		holderToConfirm = null;
		await new Promise((resolve) => setTimeout(resolve, DIALOG_EXIT_MS));
		// Staff can close this dialog while the request runs; a toast outlives it.
		if (closed) warnBannedHolder(message, name);
		else bannedHolders.push({ id, name, message });
	}

	const confirmPaymentMutation = createMutation(() => ({
		mutationFn: async (heldPassId: string) => {
			const response = await seriespassadminConfirmSeriesPassPayment({
				path: { series_id: seriesId, held_pass_id: heldPassId },
				headers: { Authorization: `Bearer ${accessToken}` }
			});
			if (response.error) {
				throw new Error(
					extractErrorMessage(response.error, m['seriesPassAdmin.confirmPaymentFailed']())
				);
			}
			return response.data;
		},
		// Read at the start: staff can leave the page before the answer.
		onMutate: () => bannedMessage,
		onSuccess: async (held, heldPassId, message) => {
			// Before the refetch, so a failed refetch cannot hide the warning. It
			// replaces the success toast: its text already says the payment is confirmed.
			if (held?.holder_banned) {
				await showBannedHolder(heldPassId, holderDisplay(held).name, message);
			}
			await invalidateAdminPasses(queryClient, seriesId);
			if (!held?.holder_banned) toast.success(m['seriesPassAdmin.confirmPaymentSuccess']());
			holderToConfirm = null;
		},
		onError: (error) => {
			toast.error(
				error instanceof Error ? error.message : m['seriesPassAdmin.confirmPaymentFailed']()
			);
			holderToConfirm = null;
		}
	}));

	// Cancel a held pass (refunds remaining events server-side)
	let holderToCancel = $state<HeldSeriesPassAdminSchema | null>(null);
	let cancelReason = $state('');

	const cancelMutation = createMutation(() => ({
		mutationFn: async ({ heldPassId, reason }: { heldPassId: string; reason: string }) => {
			const response = await seriespassadminCancelSeriesPass({
				path: { series_id: seriesId, held_pass_id: heldPassId },
				body: { reason: reason.trim() || null },
				headers: { Authorization: `Bearer ${accessToken}` }
			});
			if (response.error) {
				throw new Error(
					extractErrorMessage(response.error, m['seriesPassAdmin.cancelHolderFailed']())
				);
			}
			return response.data;
		},
		onSuccess: async (_, { heldPassId }) => {
			bannedHolders = bannedHolders.filter((b) => b.id !== heldPassId);
			await invalidateAdminPasses(queryClient, seriesId);
			toast.success(m['seriesPassAdmin.cancelHolderSuccess']());
			holderToCancel = null;
			cancelReason = '';
		},
		onError: (error) => {
			toast.error(
				error instanceof Error ? error.message : m['seriesPassAdmin.cancelHolderFailed']()
			);
		}
	}));

	function holderDisplay(holder: HeldSeriesPassAdminSchema) {
		return heldPassHolderDisplay(holder, m['erasedHolder.badge']());
	}

	const isOffline = $derived(pass.payment_method === 'offline');
</script>

<Dialog open onOpenChange={onClose}>
	<DialogContent class="max-h-[90vh] overflow-y-auto sm:max-w-[720px]">
		<DialogHeader>
			<DialogTitle>{m['seriesPassAdmin.holdersTitle']({ name: pass.name })}</DialogTitle>
			<!-- Empty without data: a count of 0 would be false while loading or after a failure. -->
			<DialogDescription>
				{holdersQuery.data ? m['seriesPassAdmin.holdersDescription']({ count: totalCount }) : ''}
			</DialogDescription>
		</DialogHeader>

		{#each bannedHolders as banned (banned.id)}
			<div
				role="alert"
				class="flex items-start gap-3 rounded-md border border-border bg-muted/40 p-3 text-sm text-foreground"
				{@attach (node: HTMLElement) => node.scrollIntoView?.({ block: 'nearest' })}
			>
				<ToneTile tone="warning" size="sm" icon={TriangleAlert} />
				<div>
					<p class="font-medium">{banned.message}</p>
					<p class="text-muted-foreground">{banned.name}</p>
				</div>
			</div>
		{/each}

		<!-- Search (SearchInput debounces internally) -->
		<SearchInput
			value={debouncedSearch}
			onSearch={handleSearch}
			placeholder={m['seriesPassAdmin.holdersSearchPlaceholder']()}
			ariaLabel={m['seriesPassAdmin.holdersSearchPlaceholder']()}
		/>

		{#if holdersLoad.failed}
			<LoadError message={m['seriesPassAdmin.holdersLoadFailed']()} retry={holdersLoad} />
		{:else if holdersQuery.isLoading}
			<div class="flex items-center justify-center py-8" role="status">
				<Loader2 class="h-6 w-6 animate-spin text-muted-foreground" aria-hidden="true" />
				<span class="sr-only">{m['seriesPass.loading']()}</span>
			</div>
		{:else if holders.length === 0}
			<p class="rounded-md border border-dashed p-6 text-center text-sm text-muted-foreground">
				{m['seriesPassAdmin.noHolders']()}
			</p>
		{:else}
			<div class="overflow-x-auto">
				<table class="w-full text-sm">
					<thead>
						<tr class="border-b text-left text-xs uppercase text-muted-foreground">
							<th scope="col" class="px-2 py-2">{m['seriesPassAdmin.holderColumn']()}</th>
							<th scope="col" class="px-2 py-2">{m['seriesPassAdmin.statusColumn']()}</th>
							<th scope="col" class="px-2 py-2">{m['seriesPassAdmin.pricePaidColumn']()}</th>
							<th scope="col" class="px-2 py-2">{m['seriesPassAdmin.purchasedColumn']()}</th>
							<th scope="col" class="px-2 py-2">
								<span class="sr-only">{m['seriesPassAdmin.actionsColumn']()}</span>
							</th>
						</tr>
					</thead>
					<tbody>
						{#each holders as holder (holder.id)}
							{@const display = holderDisplay(holder)}
							<tr class="border-b last:border-0">
								<td class="px-2 py-3">
									<div class="font-medium">{display.name}</div>
									{#if display.email}
										<div class="text-xs text-muted-foreground">{display.email}</div>
									{/if}
									{#if isErasedHolder(holder)}
										<ErasedHolderBadge class="mt-1" />
									{/if}
								</td>
								<td class="px-2 py-3">
									<TicketStatusBadge status={holder.status} />
								</td>
								<td class="px-2 py-3">
									{formatPrice(holder.price_paid, pass.currency, m['seriesPass.free']())}
								</td>
								<td class="px-2 py-3">{formatDate(holder.created_at)}</td>
								<td class="px-2 py-3">
									<div class="flex justify-end gap-2">
										{#if isOffline && holder.status === 'pending'}
											<Button
												size="sm"
												variant="outline"
												onclick={() => (holderToConfirm = holder)}
												disabled={confirmPaymentMutation.isPending}
											>
												{m['seriesPassAdmin.confirmPaymentButton']()}
											</Button>
										{/if}
										{#if holder.status !== 'cancelled'}
											<Button
												size="sm"
												variant="destructive"
												onclick={() => {
													cancelReason = '';
													holderToCancel = holder;
												}}
												disabled={cancelMutation.isPending}
											>
												{m['seriesPassAdmin.cancelHolderButton']()}
											</Button>
										{/if}
									</div>
								</td>
							</tr>
						{/each}
					</tbody>
				</table>
			</div>

			{#if totalPages > 1}
				<div class="flex items-center justify-between">
					<Button
						variant="outline"
						size="sm"
						onclick={() => (currentPage = Math.max(1, currentPage - 1))}
						disabled={currentPage <= 1}
					>
						{m['seriesPass.previous']()}
					</Button>
					<span class="text-sm text-muted-foreground">
						{m['seriesPass.pageIndicator']({ currentPage, totalPages })}
					</span>
					<Button
						variant="outline"
						size="sm"
						onclick={() => (currentPage = Math.min(totalPages, currentPage + 1))}
						disabled={currentPage >= totalPages}
					>
						{m['seriesPass.next']()}
					</Button>
				</div>
			{/if}
		{/if}
	</DialogContent>
</Dialog>

<!-- Confirm offline payment -->
<ConfirmDialog
	isOpen={!!holderToConfirm}
	title={m['seriesPassAdmin.confirmPaymentTitle']()}
	message={m['seriesPassAdmin.confirmPaymentMessage']({
		name: holderToConfirm ? holderDisplay(holderToConfirm).name : '',
		price: formatPrice(holderToConfirm?.price_paid, pass.currency, m['seriesPass.free']())
	})}
	confirmText={m['seriesPassAdmin.confirmPaymentButton']()}
	cancelText={m['seriesPass.cancelButton']()}
	variant="warning"
	onConfirm={() => holderToConfirm?.id && confirmPaymentMutation.mutate(holderToConfirm.id)}
	onCancel={() => (holderToConfirm = null)}
/>

<!-- Cancel held pass (with optional reason) -->
{#if holderToCancel}
	<Dialog open onOpenChange={() => (holderToCancel = null)}>
		<DialogContent class="max-h-[90vh] overflow-y-auto sm:max-w-[440px]">
			<DialogHeader>
				<DialogTitle>{m['seriesPassAdmin.cancelHolderTitle']()}</DialogTitle>
				<DialogDescription>
					{m['seriesPassAdmin.cancelHolderMessage']({ name: holderDisplay(holderToCancel).name })}
				</DialogDescription>
			</DialogHeader>
			<div>
				<Label for="cancel-reason">{m['seriesPassAdmin.cancelReasonLabel']()}</Label>
				<Input
					id="cancel-reason"
					bind:value={cancelReason}
					placeholder={m['seriesPassAdmin.cancelReasonPlaceholder']()}
					maxlength={500}
				/>
			</div>
			<div class="flex justify-end gap-2">
				<Button
					variant="outline"
					onclick={() => (holderToCancel = null)}
					disabled={cancelMutation.isPending}
				>
					{m['seriesPassAdmin.keepPassButton']()}
				</Button>
				<Button
					variant="destructive"
					onclick={() =>
						holderToCancel?.id &&
						cancelMutation.mutate({ heldPassId: holderToCancel.id, reason: cancelReason })}
					disabled={cancelMutation.isPending}
				>
					{#if cancelMutation.isPending}
						{m['seriesPass.processing']()}
					{:else}
						{m['seriesPassAdmin.cancelHolderConfirm']()}
					{/if}
				</Button>
			</div>
		</DialogContent>
	</Dialog>
{/if}
