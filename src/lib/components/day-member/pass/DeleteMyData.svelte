<script lang="ts">
	import ConfirmDeleteDetails from '$lib/components/common/ConfirmDeleteDetails.svelte';
	import type { DeleteOutcome } from '$lib/server/day-member-pass';
	import * as m from '$lib/paraglide/messages.js';

	interface Props {
		token: string;
		/** The answer of the last attempt, when it left the ticket in place. */
		failure: Extract<DeleteOutcome, 'throttled' | 'error'> | null;
	}
	const { token, failure }: Props = $props();
</script>

<ConfirmDeleteDetails
	{token}
	{failure}
	triggerText={m['dayMember.deleteButton']()}
	question={m['dayMember.deleteQuestion']()}
	confirmText={m['dayMember.deleteConfirm']()}
	busyText={m['dayMember.deleting']()}
	keepText={m['dayMember.deleteCancel']()}
>
	{#snippet consequences()}
		<p class="text-sm">{m['dayMember.deleteConsequences']()}</p>
		<p class="text-sm">{m['dayMember.deleteHashNote']()}</p>
	{/snippet}
	{#snippet failureText(shown)}
		{#if shown === 'throttled'}
			<p class="font-bold">{m['dayMember.throttledTitle']()}</p>
			<p>{m['dayMember.throttledBody']()}</p>
		{:else}
			<p>{m['dayMember.deleteFailed']()}</p>
		{/if}
	{/snippet}
</ConfirmDeleteDetails>
