<script lang="ts">
	import { Check, Minus } from '@lucide/svelte';
	import * as m from '$lib/paraglide/messages.js';
	import { formatDateTime } from '$lib/utils/date';
	import type { StoredAnswer } from '$lib/utils/stored-checkbox-answers';
	import { hasLink } from './CheckboxAnswers.svelte';
	import MarkdownContent from './MarkdownContent.svelte';
	import StatusBadge from './StatusBadge.svelte';

	/**
	 * The stored checkbox answers of one ticket, RSVP or register entry (#1610),
	 * read-only: the texts as the person saw them. It is not a form.
	 */
	interface Props {
		answers: StoredAnswer[];
		/** The time of the answers that carry no time of their own. */
		answeredAt?: string | null;
	}

	const { answers, answeredAt = null }: Props = $props();

	const uid = $props.id();

	const timeOf = (answer: StoredAnswer): string | null => answer.answered_at ?? answeredAt;

	/** The time that all answers share: it is shown once. */
	const sharedTime = $derived.by(() => {
		const times = new Set(answers.map(timeOf));
		return times.size === 1 ? ([...times][0] ?? null) : null;
	});

	const anyLink = $derived(answers.some((answer) => hasLink(answer.text)));

	const groups = $derived.by(() => {
		const numbered = answers.map((answer, index) => ({ answer, number: index + 1 }));
		const tierNames = [
			...new Set(answers.filter((a) => a.scope === 'tier').map((answer) => answer.tier_name ?? ''))
		];
		return [
			{
				legend: m['checkboxes.legendEvent'](),
				rows: numbered.filter(({ answer }) => answer.scope === 'event')
			},
			...tierNames.map((tierName) => ({
				legend: m['checkboxes.legendTier']({ tierName }),
				rows: numbered.filter(
					({ answer }) => answer.scope === 'tier' && (answer.tier_name ?? '') === tierName
				)
			}))
		].filter((group) => group.rows.length > 0);
	});

	const answeredOn = (time: string): string =>
		m['checkboxes.answeredAt']({ date: formatDateTime(time) });
</script>

{#if answers.length === 0}
	<p class="text-sm text-muted-foreground">{m['checkboxes.answersEmpty']()}</p>
{:else}
	<div class="min-w-0 space-y-4">
		{#if sharedTime}
			<p class="text-sm text-muted-foreground">{answeredOn(sharedTime)}</p>
		{/if}
		{#if anyLink}
			<p class="text-xs text-muted-foreground">{m['checkboxes.linksNewTab']()}</p>
		{/if}
		{#each groups as group, groupIndex (group.legend)}
			<section class="min-w-0 space-y-2" aria-labelledby="{uid}-group-{groupIndex}">
				<h3 id="{uid}-group-{groupIndex}" class="break-words text-sm font-bold">
					{group.legend}
				</h3>
				<ul class="min-w-0 space-y-2">
					{#each group.rows as { answer, number } (number)}
						{@const time = timeOf(answer)}
						<li class="min-w-0 space-y-2 rounded-md border border-border p-3">
							<MarkdownContent
								content={answer.text}
								linksInNewTab
								ariaLabel={m['checkboxes.longTextRegion']({ number })}
								class="min-w-0 break-words focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
							/>
							<div class="flex flex-wrap items-center gap-2">
								<StatusBadge
									tone={answer.accepted ? 'success' : 'neutral'}
									icon={answer.accepted ? Check : Minus}
									label={answer.accepted
										? m['checkboxes.answerAccepted']()
										: m['checkboxes.answerNotAccepted']()}
								/>
								<span class="text-xs text-muted-foreground">
									{answer.required ? m['checkboxes.required']() : m['checkboxes.optional']()}
								</span>
								{#if !sharedTime && time}
									<span class="text-xs text-muted-foreground">{answeredOn(time)}</span>
								{/if}
							</div>
						</li>
					{/each}
				</ul>
			</section>
		{/each}
	</div>
{/if}
