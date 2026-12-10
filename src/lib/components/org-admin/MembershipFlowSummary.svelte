<script lang="ts">
	import * as m from '$lib/paraglide/messages.js';
	import { membershipFlowSummary } from '$lib/utils/membership-flow';
	import { cn } from '$lib/utils/cn';

	interface Props {
		acceptsRequests: boolean;
		hasQuestionnaire: boolean;
		questionnaireName: string | null;
		requiresApproval: boolean;
		class?: string;
	}

	const {
		acceptsRequests,
		hasQuestionnaire,
		questionnaireName,
		requiresApproval,
		class: className
	}: Props = $props();

	const summary = $derived(
		membershipFlowSummary({
			acceptsRequests,
			hasQuestionnaire,
			questionnaireName,
			requiresApproval
		})
	);
</script>

<div
	class={cn('space-y-1 rounded-md border border-border bg-muted/50 p-3 text-sm', className)}
	data-testid="membership-flow-summary"
>
	<p class="font-bold">{m['membershipFlow.summaryLabel']()}</p>
	<p aria-live="polite">{summary}</p>
	{#if acceptsRequests}
		<p class="text-muted-foreground">{m['membershipFlow.summaryPaidNote']()}</p>
	{/if}
</div>
