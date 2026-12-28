<script lang="ts">
	import * as m from '$lib/paraglide/messages.js';
	import type { SimilarBlacklistEntrySchema } from '$lib/api/generated/types.gen';
	import { Info } from '@lucide/svelte';
	import { cn } from '$lib/utils';

	interface Props {
		/** May be missing on data cached before the backend sent the field. */
		entries: SimilarBlacklistEntrySchema[] | undefined;
		/** Set only where the request can be approved. */
		showHint?: boolean;
		class?: string;
	}

	const { entries, showHint = false, class: className }: Props = $props();

	const names = $derived((entries ?? []).map((entry) => entry.name).join(', '));
</script>

<!-- Information only: neutral colours and no live region, so it never reads as an error. -->
{#if entries?.length}
	<div
		class={cn(
			'flex min-w-0 gap-2 rounded-md border border-border bg-muted/50 p-2 text-sm',
			className
		)}
		data-testid="similar-blacklist-names"
	>
		<Info class="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
		<div class="min-w-0 [overflow-wrap:anywhere]">
			<p class="text-foreground">{m['membershipRequestCard.similarNames']({ names })}</p>
			{#if showHint}
				<p class="text-muted-foreground">{m['membershipRequestCard.similarNamesHint']()}</p>
			{/if}
		</div>
	</div>
{/if}
