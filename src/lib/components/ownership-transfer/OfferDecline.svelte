<script lang="ts">
	import { enhance, applyAction } from '$app/forms';
	import * as m from '$lib/paraglide/messages.js';
	import ConfirmDialog from '$lib/components/common/ConfirmDialog.svelte';

	interface Props {
		token: string;
	}

	const { token }: Props = $props();

	let isOpen = $state(false);
	let isSubmitting = $state(false);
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
	use:enhance={() => {
		if (isSubmitting) return;
		isSubmitting = true;
		return async ({ result }) => {
			isSubmitting = false;
			// No invalidation: the load would run again without the token.
			await applyAction(result);
		};
	}}
>
	<input type="hidden" name="token" value={token} />
	<button
		type="button"
		disabled={isSubmitting}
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
