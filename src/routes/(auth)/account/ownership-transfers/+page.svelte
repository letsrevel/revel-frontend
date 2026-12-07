<script lang="ts">
	import { enhance, applyAction } from '$app/forms';
	import { invalidateAll } from '$app/navigation';
	import { page } from '$app/state';
	import { tick } from 'svelte';
	import { ArrowRightLeft } from '@lucide/svelte';
	import * as m from '$lib/paraglide/messages.js';
	import { brandName } from '$lib/seo/tenant';
	import { formatDateTime } from '$lib/utils/date';
	import { isWaitingTransfer, transferStatusView } from '$lib/utils/ownership-transfer';
	import type { OwnershipTransferSchema } from '$lib/api/generated/types.gen';
	import PageHeader from '$lib/components/common/PageHeader.svelte';
	import EmptyState from '$lib/components/common/EmptyState.svelte';
	import StatusBadge from '$lib/components/common/StatusBadge.svelte';
	import ConfirmDialog from '$lib/components/common/ConfirmDialog.svelte';
	import { Button } from '$lib/components/ui/button';
	import type { PageData } from './$types';

	interface Props {
		data: PageData;
	}

	const { data }: Props = $props();

	let pending = $state<OwnershipTransferSchema | null>(null);
	let trigger: HTMLElement | null = null;
	let isSubmitting = $state(false);
	let status = $state('');
	let error = $state('');
	let formEl = $state<HTMLFormElement | null>(null);
	let statusEl = $state<HTMLElement | null>(null);

	function askCancel(transfer: OwnershipTransferSchema, event: MouseEvent): void {
		trigger = event.currentTarget as HTMLElement;
		status = '';
		error = '';
		pending = transfer;
	}

	function dismiss(): void {
		pending = null;
		// Back to the button that opened the dialog.
		queueMicrotask(() => trigger?.focus());
	}

	function confirm(): void {
		formEl?.requestSubmit();
	}
</script>

<svelte:head>
	<title>{m['ownershipTransfer.incoming.pageTitle']()} | {brandName(page.data.tenant)}</title>
</svelte:head>

<div>
	<PageHeader
		kicker={m['myInvoices.account']()}
		title={m['ownershipTransfer.incoming.title']()}
		subtitle={m['ownershipTransfer.incoming.subtitle']()}
		class="mb-8"
	/>

	<!-- A focus target, not a live region: the focus move reads the result once. -->
	{#if status}
		<div
			bind:this={statusEl}
			tabindex="-1"
			class="text-sm text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
		>
			{status}
		</div>
	{/if}
	{#if error}
		<p role="alert" class="mb-4 text-sm font-medium text-destructive">{error}</p>
	{/if}

	{#if data.loadError}
		<p role="alert" class="rounded-md border border-destructive bg-destructive/10 p-4 text-sm">
			<span class="font-medium text-destructive">
				{m['ownershipTransfer.incoming.loadFailed']()}
			</span>
			<span class="mt-1 block text-foreground">{data.loadError}</span>
		</p>
	{:else if data.transfers.length === 0}
		<EmptyState
			icon={ArrowRightLeft}
			level={2}
			title={m['ownershipTransfer.incoming.emptyTitle']()}
			body={m['ownershipTransfer.incoming.emptyBody']()}
		/>
	{:else}
		<ul class="space-y-3" aria-label={m['ownershipTransfer.incoming.listLabel']()}>
			{#each data.transfers as transfer (transfer.id)}
				{@const view = transferStatusView(transfer)}
				<li class="rounded-lg border border-border bg-card p-4" data-testid="incoming-transfer">
					<div class="flex flex-wrap items-center justify-between gap-2">
						<h2 class="font-bold">{transfer.organization.name}</h2>
						<StatusBadge label={view.label} tone={view.tone} size="sm" />
					</div>

					<div class="mt-2 space-y-1 text-sm text-muted-foreground">
						{#if transfer.status === 'offered'}
							<p>
								{transfer.expires_at
									? m['ownershipTransfer.incoming.offeredUntil']({
											date: formatDateTime(transfer.expires_at)
										})
									: m['ownershipTransfer.incoming.offeredNoDate']()}
							</p>
							<p>{m['ownershipTransfer.incoming.offerInEmail']()}</p>
						{:else if transfer.status === 'pending_confirmation'}
							<p>{m['ownershipTransfer.incoming.pendingConfirmation']()}</p>
						{:else if transfer.status === 'accepted'}
							{#if isWaitingTransfer(transfer) || !transfer.completes_at}
								<p>{m['ownershipTransfer.legal.waiting']()}</p>
							{:else}
								<p>
									{m['ownershipTransfer.legal.completesOn']({
										date: formatDateTime(transfer.completes_at)
									})}
								</p>
							{/if}
						{/if}
					</div>

					{#if transfer.status === 'accepted'}
						<div class="mt-3">
							<Button
								type="button"
								variant="outline"
								disabled={isSubmitting}
								onclick={(e: MouseEvent) => askCancel(transfer, e)}
							>
								{m['ownershipTransfer.incoming.cancel']()}
							</Button>
						</div>
					{/if}
				</li>
			{/each}
		</ul>
	{/if}

	<form
		bind:this={formEl}
		method="POST"
		action="?/cancel"
		class="hidden"
		use:enhance={() => {
			const name = pending?.organization.name ?? '';
			isSubmitting = true;
			return async ({ result }) => {
				isSubmitting = false;
				if (result.type === 'success') {
					pending = null;
					status = m['ownershipTransfer.incoming.cancelled']({ organization: name });
					// Reload first: by then the confirm dialog has closed and cannot take focus
					// back to its trigger. `finally`: a failed reload still focuses the result.
					try {
						await invalidateAll();
					} finally {
						await tick();
						statusEl?.focus();
					}
				} else if (result.type === 'redirect') {
					await applyAction(result);
				} else {
					const failure = result.type === 'failure' ? result.data : undefined;
					error =
						typeof failure?.cancelError === 'string'
							? failure.cancelError
							: m['ownershipTransfer.error.generic']();
					dismiss();
				}
			};
		}}
	>
		<input type="hidden" name="transfer_id" value={pending?.id ?? ''} />
	</form>

	<ConfirmDialog
		isOpen={pending !== null}
		title={m['ownershipTransfer.incoming.cancelTitle']()}
		message={m['ownershipTransfer.incoming.cancelMessage']({
			organization: pending?.organization.name ?? ''
		})}
		confirmText={m['ownershipTransfer.incoming.cancelConfirm']()}
		cancelText={m['ownershipTransfer.incoming.cancelKeep']()}
		confirmDisabled={isSubmitting}
		variant="danger"
		onConfirm={confirm}
		onCancel={dismiss}
	/>
</div>
