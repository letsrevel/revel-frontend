<script lang="ts">
	import * as m from '$lib/paraglide/messages.js';
	import { enhance } from '$app/forms';
	import type { SubmitFunction } from '@sveltejs/kit';
	import type { OwnershipTransferSchema } from '$lib/api/generated/types.gen';
	import StatusBadge from '$lib/components/common/StatusBadge.svelte';
	import SectionHeader from '$lib/components/common/SectionHeader.svelte';
	import ConfirmDialog from '$lib/components/common/ConfirmDialog.svelte';
	import { createConfirm } from '$lib/components/common/confirm.svelte';
	import { Button } from '$lib/components/ui/button';
	import { formatDateTime } from '$lib/utils/date';
	import { isWaitingTransfer, transferStatusView } from '$lib/utils/ownership-transfer';

	interface Props {
		transfer: OwnershipTransferSchema;
		/** The cancel action's failure text, if the last cancel failed. */
		cancelError?: string | null;
	}

	const { transfer, cancelError = null }: Props = $props();

	const view = $derived(transferStatusView(transfer));
	const waiting = $derived(isWaitingTransfer(transfer));

	const confirmation = createConfirm();
	let cancelling = $state(false);
	let cancelForm = $state<HTMLFormElement | null>(null);
	let cancelButton = $state<HTMLButtonElement | null>(null);

	async function askCancel(): Promise<void> {
		const ok = await confirmation.ask({
			title: m['ownershipTransfer.owner.cancel.title'](),
			message: m['ownershipTransfer.owner.cancel.message'](),
			confirmLabel: m['ownershipTransfer.owner.cancel.confirm'](),
			destructive: true
		});
		if (ok) cancelForm?.requestSubmit();
		else cancelButton?.focus();
	}

	const handleCancel: SubmitFunction = () => {
		cancelling = true;
		return async ({ update }) => {
			await update();
			cancelling = false;
		};
	};
</script>

<section
	class="space-y-4 rounded-lg border border-border bg-card p-6 shadow-sm"
	aria-labelledby="transfer-status-heading"
	data-testid="transfer-status-card"
>
	<div class="flex flex-wrap items-center justify-between gap-3">
		<SectionHeader
			id="transfer-status-heading"
			title={m['ownershipTransfer.owner.status.heading']()}
			level={2}
		/>
		<StatusBadge tone={view.tone} label={view.label} size="md" />
	</div>

	<dl class="grid gap-4 text-sm sm:grid-cols-2">
		<div>
			<dt class="font-medium text-muted-foreground">
				{m['ownershipTransfer.owner.status.recipient']()}
			</dt>
			<dd class="mt-1 break-all">{transfer.recipient_email}</dd>
		</div>
		<div>
			<dt class="font-medium text-muted-foreground">
				{m['ownershipTransfer.owner.status.role']()}
			</dt>
			<dd class="mt-1">
				{transfer.previous_owner_role === 'leave'
					? m['ownershipTransfer.legal.leaves']()
					: m['ownershipTransfer.legal.staysStaff']()}
			</dd>
		</div>
	</dl>

	<div class="space-y-2 text-sm" data-testid="transfer-next-step">
		<p class="font-medium text-muted-foreground">{m['ownershipTransfer.owner.status.next']()}</p>
		{#if transfer.status === 'pending_confirmation'}
			<p>{m['ownershipTransfer.owner.status.stepPending']()}</p>
		{:else if transfer.status === 'offered'}
			<p>{m['ownershipTransfer.owner.status.stepOffered']()}</p>
			{#if transfer.offered_at}
				<p>
					{m['ownershipTransfer.owner.status.offeredAt']({
						date: formatDateTime(transfer.offered_at)
					})}
				</p>
			{/if}
			{#if transfer.expires_at}
				<p>
					{m['ownershipTransfer.owner.status.expiresAt']({
						date: formatDateTime(transfer.expires_at)
					})}
				</p>
			{/if}
		{:else if transfer.status === 'accepted'}
			{#if waiting || !transfer.completes_at}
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

	{#if cancelError}
		<p role="alert" class="text-sm text-destructive" data-testid="transfer-cancel-error">
			{cancelError}
		</p>
	{/if}

	<form bind:this={cancelForm} method="POST" action="?/cancel" use:enhance={handleCancel}>
		<Button
			bind:ref={cancelButton}
			type="button"
			variant="outline"
			disabled={cancelling}
			onclick={askCancel}
		>
			{cancelling
				? m['ownershipTransfer.owner.cancel.working']()
				: m['ownershipTransfer.owner.cancel.button']()}
		</Button>
	</form>
</section>

<ConfirmDialog {...confirmation.dialogProps} />
