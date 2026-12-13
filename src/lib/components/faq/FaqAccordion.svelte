<script lang="ts">
	import { ChevronDown } from '@lucide/svelte';
	import type { FaqEntry } from '$lib/api/generated/types.gen';
	import MarkdownContent from '$lib/components/common/MarkdownContent.svelte';
	import { cn } from '$lib/utils/cn';

	interface Props {
		entries: FaqEntry[];
		class?: string;
	}

	let { entries, class: className }: Props = $props();

	// Never render an empty <details>.
	const visible = $derived(
		(entries ?? []).filter((e) => e.question.trim() !== '' && e.answer.trim() !== '')
	);
</script>

{#if visible.length > 0}
	<div class={cn('space-y-2', className)} data-testid="faq-accordion">
		{#each visible as entry, i (i)}
			<details class="group rounded-lg border border-border bg-card text-foreground">
				<summary
					class="flex min-h-[44px] cursor-pointer list-none items-center justify-between gap-3 rounded-lg px-4 py-2 font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden"
				>
					<span class="min-w-0 break-words">{entry.question}</span>
					<ChevronDown
						class="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180"
						aria-hidden="true"
					/>
				</summary>
				<div class="border-t border-border px-4 py-3">
					<MarkdownContent content={entry.answer} class="prose dark:prose-invert" />
				</div>
			</details>
		{/each}
	</div>
{/if}
