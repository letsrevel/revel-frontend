<script lang="ts">
	import * as m from '$lib/paraglide/messages.js';
	import { groupEventTypes, type FieldIssue } from '$lib/utils/webhooks';
	import { eventTypeLabel, groupLabel, issueMessage } from './labels';

	interface Props {
		/** Types the API offers. */
		available: string[];
		selected: string[];
		issues?: FieldIssue[];
	}

	let { available, selected = $bindable(), issues = [] }: Props = $props();

	const groups = $derived(groupEventTypes(available));
	const invalid = $derived(issues.length > 0);

	function toggle(type: string, checked: boolean): void {
		selected = checked
			? [...selected.filter((t) => t !== type), type]
			: selected.filter((t) => t !== type);
	}
</script>

<fieldset
	class="space-y-4"
	aria-describedby={invalid ? 'webhook-events-error' : 'webhook-events-hint'}
>
	<legend class="text-sm font-semibold">{m['orgAdminWebhooks.events_legend']()}</legend>
	<p id="webhook-events-hint" class="text-xs text-muted-foreground">
		{m['orgAdminWebhooks.events_hint']()}
	</p>
	{#each groups as group (group.id)}
		<fieldset class="space-y-2">
			<legend class="text-xs font-extrabold uppercase tracking-[0.12em] text-muted-foreground">
				{groupLabel(group.id)}
			</legend>
			{#each group.types as type (type)}
				<label class="flex min-h-[2.5rem] cursor-pointer items-center gap-3 text-sm">
					<input
						type="checkbox"
						class="h-4 w-4 shrink-0 rounded border border-input accent-primary"
						name="event_types"
						value={type}
						checked={selected.includes(type)}
						aria-invalid={invalid ? 'true' : undefined}
						onchange={(e) => toggle(type, e.currentTarget.checked)}
					/>
					<span>{eventTypeLabel(type)}</span>
				</label>
			{/each}
		</fieldset>
	{/each}
	{#if invalid}
		<div id="webhook-events-error" class="space-y-0.5 text-xs font-medium text-destructive">
			{#each issues as issue, i (i)}<p>{issueMessage(issue)}</p>{/each}
		</div>
	{/if}
</fieldset>
