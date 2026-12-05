<script lang="ts">
	import * as m from '$lib/paraglide/messages.js';
	import { Loader2 } from '@lucide/svelte';
	import {
		Dialog,
		DialogContent,
		DialogDescription,
		DialogFooter,
		DialogHeader,
		DialogTitle
	} from '$lib/components/ui/dialog';
	import { Button } from '$lib/components/ui/button';

	interface Props {
		open: boolean;
		name: string;
		deleting?: boolean;
		/** Message for a failed delete. Shown inside the dialog. */
		error?: string | null;
		onConfirm: () => void;
		onOpenChange: (open: boolean) => void;
	}

	const { open, name, deleting = false, error = null, onConfirm, onOpenChange }: Props = $props();
</script>

<Dialog {open} onOpenChange={(next) => !deleting && onOpenChange(next)}>
	<DialogContent showCloseButton={!deleting}>
		<DialogHeader>
			<DialogTitle>{m['orgAdminWebhooks.delete_title']({ name })}</DialogTitle>
			<DialogDescription>{m['orgAdminWebhooks.delete_body']({ name })}</DialogDescription>
		</DialogHeader>
		{#if error}
			<p role="alert" class="text-sm font-medium text-destructive" data-testid="delete-error">
				{error}
			</p>
		{/if}
		<DialogFooter>
			<Button variant="outline" disabled={deleting} onclick={() => onOpenChange(false)}>
				{m['orgAdminWebhooks.cancel']()}
			</Button>
			<Button variant="destructive" disabled={deleting} onclick={onConfirm}>
				{#if deleting}<Loader2 class="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />{/if}
				{m['orgAdminWebhooks.delete_confirm']()}
			</Button>
		</DialogFooter>
	</DialogContent>
</Dialog>
