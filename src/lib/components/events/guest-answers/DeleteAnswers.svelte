<script lang="ts">
	import ConfirmDeleteDetails from '$lib/components/common/ConfirmDeleteDetails.svelte';
	import type { DeleteAnswersOutcome } from '$lib/server/guest-questionnaire-links';
	import * as m from '$lib/paraglide/messages.js';

	interface Props {
		token: string;
		/** The answer of the last attempt, when it left the answers in place. */
		failure: Extract<DeleteAnswersOutcome, 'throttled' | 'error'> | null;
	}
	const { token, failure }: Props = $props();
</script>

<ConfirmDeleteDetails
	{token}
	{failure}
	triggerText={m['guestQuestionnaire.deleteButton']()}
	question={m['guestQuestionnaire.deleteQuestion']()}
	confirmText={m['guestQuestionnaire.deleteConfirm']()}
	busyText={m['guestQuestionnaire.deleting']()}
	keepText={m['guestQuestionnaire.deleteCancel']()}
>
	{#snippet consequences()}
		<p class="text-sm">{m['guestQuestionnaire.deleteCannotUndo']()}</p>
	{/snippet}
	{#snippet failureText(shown)}
		<p>
			{shown === 'throttled'
				? m['guestQuestionnaire.tooManyRequests']()
				: m['guestQuestionnaire.deleteFailed']()}
		</p>
	{/snippet}
</ConfirmDeleteDetails>
