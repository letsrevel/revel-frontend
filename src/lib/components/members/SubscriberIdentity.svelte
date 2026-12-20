<script lang="ts">
	import * as m from '$lib/paraglide/messages.js';
	import StatusBadge from '$lib/components/common/StatusBadge.svelte';
	import {
		isAccountless,
		subscriberLabel,
		subscriberSecondaryEmail
	} from '$lib/utils/subscriber-display';

	interface Props {
		row: {
			user_id?: string | null;
			record_id?: string | null;
			user_display_name?: string | null;
			user_email?: string | null;
		};
		nameClass?: string;
		emailClass?: string;
	}

	const {
		row,
		nameClass = 'font-medium',
		emailClass = 'text-xs text-muted-foreground'
	}: Props = $props();
	const label = $derived(subscriberLabel(row));
	const email = $derived(subscriberSecondaryEmail(row));
</script>

<div class="flex flex-wrap items-center gap-x-2 gap-y-1">
	<!-- min-w-0 + break-words: a long unbroken email used as the label wraps
	     instead of pushing the row past a phone-width dialog. -->
	<span class="min-w-0 break-words {nameClass}">{label}</span>
	{#if isAccountless(row)}
		<StatusBadge tone="neutral" size="sm" label={m['memberRegister.badgeNoAccount']()} />
	{/if}
</div>
{#if email}
	<div class={emailClass}>{email}</div>
{/if}
