<script lang="ts">
	import * as m from '$lib/paraglide/messages.js';
	import { createQuery } from '@tanstack/svelte-query';
	import { AlertTriangle } from '@lucide/svelte';
	import { liveListingsQueryOptions } from '$lib/queries/live-listings';

	interface Props {
		eventId: string;
		/** True while the pending action would stop a sale. */
		active: boolean;
		class?: string;
	}

	const { eventId, active, class: className = '' }: Props = $props();

	const live = createQuery(() => ({
		...liveListingsQueryOptions(eventId),
		enabled: active && !!eventId,
		staleTime: 0
	}));
	const platform = $derived(active && !live.isError ? (live.data ?? []).join(', ') : '');
</script>

<!-- The region stays mounted, so screen readers hear the text when it appears. -->
<div role="status">
	{#if platform}
		<div class="flex items-start gap-2 rounded-lg border border-border bg-muted p-3 {className}">
			<AlertTriangle class="mt-0.5 h-4 w-4 shrink-0 text-foreground" aria-hidden="true" />
			<div class="space-y-1 text-sm text-foreground">
				<p class="font-semibold">{m['listings.saleStopTitle']({ platform })}</p>
				<p>{m['listings.saleStopWarning']({ platform })}</p>
			</div>
		</div>
	{/if}
</div>
