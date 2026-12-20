<script lang="ts">
	import * as m from '$lib/paraglide/messages.js';
	import {
		Dialog,
		DialogContent,
		DialogDescription,
		DialogFooter,
		DialogHeader,
		DialogTitle
	} from '$lib/components/ui/dialog';
	import { Button } from '$lib/components/ui/button';
	import ComplianceCallout from '$lib/components/compliance/ComplianceCallout.svelte';
	import {
		checkInWindowText,
		type CheckInWindowError
	} from '$lib/components/tickets/check-in-window';

	/**
	 * Standalone confirm for a pass or member scan refused by the check-in window.
	 * The confirm-dialog path (ticket UUID) shows the same warning inside
	 * CheckInDialog instead. Nothing was checked in yet.
	 */
	interface Props {
		open: boolean;
		error: CheckInWindowError | null;
		pending?: boolean;
		onConfirm: () => void;
		onCancel: () => void;
	}

	const { open, error, pending = false, onConfirm, onCancel }: Props = $props();

	// Keep the last error so the content does not collapse during the exit animation.
	let lastError = $state<CheckInWindowError | null>(null);
	$effect(() => {
		if (error) lastError = error;
	});
	const shown = $derived(error ?? lastError);

	let cancelEl = $state<HTMLButtonElement | null>(null);
</script>

<Dialog {open} onOpenChange={(value) => !value && !pending && onCancel()}>
	<DialogContent
		class="sm:max-w-md"
		showCloseButton={!pending}
		escapeKeydownBehavior={pending ? 'ignore' : 'close'}
		interactOutsideBehavior={pending ? 'ignore' : 'close'}
		onOpenAutoFocus={(event) => {
			event.preventDefault();
			cancelEl?.focus();
		}}
	>
		{#if shown}
			<DialogHeader>
				<DialogTitle>
					{shown.code === 'check_in_not_open'
						? m['checkInWindow.titleNotOpen']()
						: m['checkInWindow.titleClosed']()}
				</DialogTitle>
				<DialogDescription>{m['checkInWindow.description']()}</DialogDescription>
			</DialogHeader>
			<ComplianceCallout tone="warning" role="alert" testId="checkin-window-callout">
				<p>{checkInWindowText(shown)}</p>
			</ComplianceCallout>
			<DialogFooter>
				<Button
					variant="outline"
					class="min-h-11"
					bind:ref={cancelEl}
					onclick={onCancel}
					disabled={pending}
				>
					{m['checkInWindow.cancel']()}
				</Button>
				<Button variant="outline" class="min-h-11" onclick={onConfirm} disabled={pending}>
					{pending ? m['checkInWindow.checkingInAnyway']() : m['checkInWindow.checkInAnyway']()}
				</Button>
			</DialogFooter>
		{/if}
	</DialogContent>
</Dialog>
