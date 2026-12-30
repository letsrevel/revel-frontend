<script lang="ts">
	import * as m from '$lib/paraglide/messages.js';
	import { Button } from '$lib/components/ui/button';
	import { cn } from '$lib/utils';
	import type { LoadRetry } from './load-retry.svelte';

	interface Props {
		/** What failed to load. */
		message: string;
		retry: Pick<LoadRetry, 'retrying' | 'retry'>;
		class?: string;
	}

	const { message, retry, class: className }: Props = $props();
</script>

<div class={cn('space-y-2', className)}>
	{#if !retry.retrying}
		<p role="alert" class="text-sm text-destructive">{message}</p>
	{/if}
	<!-- aria-disabled, not disabled: the button keeps the focus while the retry runs. -->
	<Button
		type="button"
		variant="outline"
		size="sm"
		onclick={() => retry.retry()}
		aria-disabled={retry.retrying}
		class={retry.retrying ? 'cursor-not-allowed opacity-50' : ''}
	>
		{m['seriesPass.retry']()}
	</Button>
	<!-- The status region is always mounted, so that its text is announced. A second
	     failure inserts a new alert. -->
	<p role="status" class="text-sm text-muted-foreground">
		{retry.retrying ? m['seriesPass.loading']() : ''}
	</p>
</div>
