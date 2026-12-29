<script lang="ts">
	import { MailWarning } from '@lucide/svelte';
	import * as m from '$lib/paraglide/messages.js';

	interface Props {
		/** `queued`, `sent` or `not_sent`; other values show nothing. */
		status: string | null;
	}
	const { status }: Props = $props();
</script>

{#if status === 'not_sent'}
	<p class="flex gap-2 rounded-md border border-highlight bg-highlight/10 p-3 text-sm">
		<MailWarning class="h-5 w-5 shrink-0" aria-hidden="true" />
		{m['dayMember.emailNotSent']()}
	</p>
{:else if status === 'queued'}
	<p class="text-sm text-muted-foreground">{m['dayMember.emailQueued']()}</p>
{:else if status === 'sent'}
	<p class="text-sm text-muted-foreground">{m['dayMember.emailSent']()}</p>
{/if}
