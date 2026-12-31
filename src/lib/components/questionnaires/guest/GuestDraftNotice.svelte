<script lang="ts">
	/** The visible notice. The caller announces it: its live region must exist before the text. */
	import * as m from '$lib/paraglide/messages.js';
	import { Button } from '$lib/components/ui/button';

	interface Props {
		onDiscard: () => void;
	}

	const { onDiscard }: Props = $props();
</script>

<div
	class="flex flex-col gap-3 rounded-[1.25rem] border-2 border-border bg-card p-4 text-card-foreground shadow-poster sm:flex-row sm:items-center sm:justify-between"
>
	<p class="min-w-0 text-sm font-medium">
		{m['guestQuestionnaire.draftRestored']()}
	</p>
	<Button
		type="button"
		variant="outline"
		class="h-auto min-h-11 w-full shrink-0 whitespace-normal sm:w-auto"
		onclick={onDiscard}
	>
		{m['guestQuestionnaire.draftDiscard']()}
	</Button>
</div>
