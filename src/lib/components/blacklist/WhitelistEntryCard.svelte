<script lang="ts">
	import * as m from '$lib/paraglide/messages.js';
	import type { WhitelistEntrySchema } from '$lib/api/generated/types.gen';
	import { Button } from '$lib/components/ui/button';
	import { Trash2, Mail, Calendar, ShieldCheck, AlertCircle } from '@lucide/svelte';
	import { formatRelativeToNow } from '$lib/utils/relative-time';
	import CommonStatusBadge from '$lib/components/common/StatusBadge.svelte';

	interface Props {
		entry: WhitelistEntrySchema;
		onRemove: (entry: WhitelistEntrySchema) => void;
		isRemoving?: boolean;
	}

	const { entry, onRemove, isRemoving = false }: Props = $props();

	// Format verified date (use decided_at if available, fallback to created_at)
	const verifiedDate = $derived(entry.decided_at || entry.created_at);
	const verifiedAgo = $derived(
		verifiedDate ? formatRelativeToNow(new Date(verifiedDate)) : m['whitelistEntryCard.unknown']()
	);

	function handleRemove() {
		onRemove(entry);
	}
</script>

<div
	class="min-w-0 rounded-lg border border-border bg-card p-4 shadow-sm transition-shadow hover:shadow-md"
>
	<div class="flex items-start justify-between gap-4">
		<!-- Entry Info -->
		<div class="min-w-0 flex-1">
			<div class="flex flex-wrap items-center gap-x-2 gap-y-1">
				<h3 class="min-w-0 font-bold text-foreground [overflow-wrap:anywhere]">
					{entry.user_display_name}
				</h3>
				<CommonStatusBadge
					tone="success"
					icon={ShieldCheck}
					label={m['whitelistEntryCard.verified']()}
					size="sm"
				/>
			</div>

			<!-- Email -->
			<div class="mt-1 flex items-center gap-2 text-sm text-muted-foreground">
				<Mail class="h-3.5 w-3.5 shrink-0" />
				<span class="min-w-0 [overflow-wrap:anywhere]">{entry.user_email}</span>
			</div>

			<!-- Matched blacklist entries info -->
			<div class="mt-2">
				<CommonStatusBadge
					tone="warning"
					icon={AlertCircle}
					size="sm"
					label={entry.matched_entries_count === 1
						? m['whitelistEntryCard.clearedMatchingSingular']({
								count: String(entry.matched_entries_count)
							})
						: m['whitelistEntryCard.clearedMatchingPlural']({
								count: String(entry.matched_entries_count)
							})}
				/>
			</div>

			<!-- Metadata -->
			<div class="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
				<span class="flex items-center gap-1">
					<Calendar class="h-3 w-3" />
					{m['whitelistEntryCard.verifiedAgo']({ date: verifiedAgo })}
				</span>
				{#if entry.approved_by_name}
					<span class="min-w-0 [overflow-wrap:anywhere]">
						{m['whitelistEntryCard.byName']({ name: entry.approved_by_name })}
					</span>
				{/if}
			</div>
		</div>

		<!-- Actions -->
		<div class="flex shrink-0">
			<Button
				variant="outline"
				size="sm"
				onclick={handleRemove}
				disabled={isRemoving}
				class="text-destructive hover:bg-destructive hover:text-destructive-foreground"
				aria-label={m['whitelistEntryCard.removeAriaLabel']({ name: entry.user_display_name })}
			>
				<Trash2 class="h-4 w-4" />
				<span class="sr-only md:not-sr-only md:ml-1">{m['whitelistEntryCard.remove']()}</span>
			</Button>
		</div>
	</div>
</div>
