<script lang="ts">
	import * as m from '$lib/paraglide/messages.js';
	import type { SubscriptionSchema } from '$lib/api/generated/types.gen';
	import { DialogHeader, DialogTitle } from '$lib/components/ui/dialog';
	import SubscriptionStatusBadge from './SubscriptionStatusBadge.svelte';
	import SubscriberIdentity from './SubscriberIdentity.svelte';
	import { formatPlanPrice, getDateLine } from '$lib/utils/subscriptions';
	import { formatDate } from '$lib/utils/date';
	import { formatDateLineDate } from '$lib/utils/plan-calendar';

	interface Props {
		sub: SubscriptionSchema;
	}

	const { sub }: Props = $props();

	function fmtDate(d: string | null | undefined): string {
		return d ? formatDate(d) : '—';
	}
</script>

<DialogHeader>
	<DialogTitle>
		<!-- `min-w-0` + `break-all` on the identity column: a flex item's
		     automatic minimum size is its CONTENT size, so without them a long
		     unbroken email (no spaces to wrap at) refuses to shrink, pushes the
		     status badge out of the dialog and makes the whole drawer scroll
		     sideways on a phone. `shrink-0` keeps the badge legible instead of
		     being squeezed to a sliver once the email does yield. -->
		<!-- `pr-8` keeps the badge clear of the dialog's absolutely positioned close X. -->
		<div class="flex items-start justify-between gap-4 pr-8">
			<div class="min-w-0">
				<SubscriberIdentity
					row={sub}
					nameClass="break-words text-base font-bold"
					emailClass="break-all text-xs text-muted-foreground"
				/>
			</div>
			<SubscriptionStatusBadge status={sub.status} class="shrink-0" />
		</div>
	</DialogTitle>
</DialogHeader>

<div class="space-y-1 text-sm">
	<div>
		<span class="font-medium">{sub.plan.name}</span>
		<span class="text-muted-foreground"> · {formatPlanPrice(sub.plan)}</span>
	</div>
	{#each [getDateLine(sub)] as line (line.kind)}
		<div class="text-xs text-muted-foreground">
			{#if line.kind === 'renewal'}
				{m['subscriptions.dateLine.renewal']({ date: formatDateLineDate(line, sub.plan) })}
			{:else if line.kind === 'cancels'}
				{m['subscriptions.dateLine.cancels']({ date: formatDateLineDate(line, sub.plan) })}
			{:else if line.kind === 'period_ends'}
				{m['subscriptions.dateLine.periodEnds']({ date: formatDateLineDate(line, sub.plan) })}
			{:else if line.kind === 'paused_since'}
				{m['subscriptions.dateLine.pausedSince']({ date: fmtDate(line.date) })}
			{:else if line.kind === 'ended'}
				{m['subscriptions.dateLine.ended']({ date: fmtDate(line.date) })}
			{:else if line.kind === 'pending'}
				{m['subscriptions.dateLine.pending']()}
			{/if}
		</div>
	{/each}
</div>
