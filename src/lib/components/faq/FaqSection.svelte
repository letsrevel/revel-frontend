<script lang="ts">
	import type { FaqEntry } from '$lib/api/generated/types.gen';
	import SectionHeader from '$lib/components/common/SectionHeader.svelte';
	import FaqAccordion from '$lib/components/faq/FaqAccordion.svelte';
	import { cn } from '$lib/utils/cn';
	import * as m from '$lib/paraglide/messages.js';

	interface FaqGroup {
		key: string;
		heading?: string;
		entries: FaqEntry[];
	}

	interface Props {
		groups: FaqGroup[];
		headingId?: string;
		class?: string;
	}

	let { groups, headingId = 'faq-heading', class: className }: Props = $props();

	// Same visibility rule as FaqAccordion: question and answer both non-blank.
	const visibleGroups = $derived(
		groups.filter((g) =>
			(g.entries ?? []).some((e) => e.question.trim() !== '' && e.answer.trim() !== '')
		)
	);
</script>

{#if visibleGroups.length > 0}
	<section aria-labelledby={headingId} class={cn('space-y-4', className)}>
		<SectionHeader volume="celebration" level={2} id={headingId} title={m['faq.publicHeading']()} />
		{#each visibleGroups as group (group.key)}
			<div class="space-y-3">
				{#if group.heading}
					<h3 class="text-lg font-bold">{group.heading}</h3>
				{/if}
				<FaqAccordion entries={group.entries} />
			</div>
		{/each}
	</section>
{/if}
