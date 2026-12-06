<script lang="ts">
	import { enhance, applyAction } from '$app/forms';
	import * as m from '$lib/paraglide/messages.js';
	import ConfirmDialog from '$lib/components/common/ConfirmDialog.svelte';

	import type { LinkActionData } from '$lib/server/ownership-transfer-link';

	interface Props {
		token: string;
		form?: LinkActionData | null;
		/** Shared with the accept form: one request at a time on the page. */
		busy?: boolean;
	}

	let { token, form = null, busy = $bindable(false) }: Props = $props();

	const declineError = $derived(form?.action === 'decline' ? (form.error ?? null) : null);

	let isOpen = $state(false);
	let formEl = $state<HTMLFormElement | null>(null);

	function confirm(): void {
		isOpen = false;
		formEl?.requestSubmit();
	}
</script>

<form
	bind:this={formEl}
	method="POST"
	action="?/decline"
	use:enhance={({ cancel }) => {
		if (busy) {
			cancel();
			return;
		}
		busy = true;
		return async ({ result }) => {
			busy = false;
			// No invalidation: the load would run again without the token.
			await applyAction(result);
		};
	}}
>
	<input type="hidden" name="token" value={token} />
	{#if declineError}
		<div role="alert" class="mb-3 rounded-md border border-destructive bg-destructive/10 p-4">
			<p class="text-sm font-medium text-destructive">{declineError}</p>
		</div>
	{/if}
	<button
		type="button"
		disabled={busy}
		onclick={() => (isOpen = true)}
		class="inline-flex h-10 w-full items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium transition-colors hover:bg-accent hover:text-accent-foreground focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
	>
		{m['ownershipTransfer.offer.decline']()}
	</button>
</form>

<ConfirmDialog
	{isOpen}
	variant="danger"
	title={m['ownershipTransfer.offer.declineTitle']()}
	message={m['ownershipTransfer.offer.declineMessage']()}
	confirmText={m['ownershipTransfer.offer.declineConfirm']()}
	cancelText={m['ownershipTransfer.offer.declineKeep']()}
	onConfirm={confirm}
	onCancel={() => (isOpen = false)}
/>
