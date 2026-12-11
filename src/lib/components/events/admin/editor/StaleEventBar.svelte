<script lang="ts">
	import * as m from '$lib/paraglide/messages.js';
	import { Button } from '$lib/components/ui/button';
	import { RefreshCw } from '@lucide/svelte';

	/** Reload discards the unsaved edits, so the banner tells the organizer to copy them first. */
	function reload(): void {
		window.location.reload();
	}
</script>

<div
	class="flex flex-col gap-3 rounded-md bg-destructive/10 p-4 text-destructive sm:flex-row sm:items-center sm:justify-between"
	role="alert"
	data-testid="stale-event-bar"
>
	<div class="min-w-0">
		<p class="font-semibold">{m['eventEditor.staleTitle']()}</p>
		<p class="mt-1 text-sm">{m['eventEditor.staleBody']()}</p>
		<p class="mt-1 text-sm">{m['eventEditor.staleKeepHint']()}</p>
	</div>
	<Button
		type="button"
		variant="outline"
		class="min-h-[44px] shrink-0 font-semibold"
		onclick={reload}
	>
		<RefreshCw aria-hidden="true" />
		{m['eventEditor.staleReload']()}
	</Button>
</div>
