<script lang="ts">
	import { createQuery, type QueryKey } from '@tanstack/svelte-query';
	import { Loader2 } from '@lucide/svelte';
	import * as m from '$lib/paraglide/messages.js';
	import {
		Dialog,
		DialogContent,
		DialogDescription,
		DialogHeader,
		DialogTitle
	} from '$lib/components/ui/dialog';
	import type { StoredAnswers } from '$lib/utils/stored-checkbox-answers';
	import StoredCheckboxAnswers from './StoredCheckboxAnswers.svelte';

	/**
	 * The stored checkbox answers of one person in a dialog. Mounted
	 * conditionally (one mount = one reading) and always open.
	 */
	interface Props {
		/** Whose answers these are. */
		name: string;
		queryKey: QueryKey;
		/** Must throw when the answers cannot be read. */
		load: () => Promise<StoredAnswers>;
		onClose: () => void;
	}

	const { name, queryKey, load, onClose }: Props = $props();

	// Nothing is kept: each opening reads the stored answers again.
	const query = createQuery(() => ({
		queryKey,
		queryFn: load,
		staleTime: 0,
		gcTime: 0
	}));
</script>

<Dialog open={true} onOpenChange={(value) => (!value ? onClose() : undefined)}>
	<DialogContent class="flex max-h-[90vh] flex-col sm:max-w-xl">
		<DialogHeader class="min-w-0 pr-6">
			<DialogTitle class="break-words">{m['checkboxes.answersOpenFor']({ name })}</DialogTitle>
			<DialogDescription>{m['checkboxes.answersIntro']()}</DialogDescription>
		</DialogHeader>
		<!-- Focusable, so that the keyboard can scroll a long list. -->
		<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
		<div
			class="min-h-0 min-w-0 overflow-y-auto rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
			role="group"
			aria-label={m['checkboxes.answersTitle']()}
			tabindex="0"
			data-testid="stored-answers-scroll"
		>
			{#if query.isPending}
				<p class="flex items-center gap-2 text-sm text-muted-foreground" role="status">
					<Loader2 class="h-4 w-4 animate-spin" aria-hidden="true" />
					{m['checkboxes.answersLoading']()}
				</p>
			{:else if query.isError}
				<p class="text-sm text-destructive" role="alert">{m['checkboxes.answersError']()}</p>
			{:else}
				<StoredCheckboxAnswers answers={query.data.answers} answeredAt={query.data.answeredAt} />
			{/if}
		</div>
	</DialogContent>
</Dialog>
