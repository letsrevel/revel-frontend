<script lang="ts">
	import { untrack } from 'svelte';
	import { enhance } from '$app/forms';
	import { Loader2 } from '@lucide/svelte';
	import { Button, buttonVariants } from '$lib/components/ui/button';
	import { cn } from '$lib/utils/cn';
	import type { DeleteOutcome } from '$lib/server/day-member-pass';
	import * as m from '$lib/paraglide/messages.js';

	interface Props {
		token: string;
		/** The answer of the last attempt, when it left the ticket in place. */
		failure: Extract<DeleteOutcome, 'throttled' | 'error'> | null;
	}
	const { token, failure }: Props = $props();

	// A native <details> asks the one question without JavaScript too. A POST
	// that failed without JavaScript renders with the question still open.
	let asking = $state(untrack(() => failure !== null));
	let isSubmitting = $state(false);
	let trigger = $state<HTMLElement | null>(null);
	let question = $state<HTMLHeadingElement | null>(null);

	function keepTicket(event: MouseEvent): void {
		// Without JavaScript the empty href reloads the page, which closes the question.
		event.preventDefault();
		asking = false;
		trigger?.focus();
	}
</script>

<div class="space-y-3">
	{#if failure}
		<div role="alert" class="rounded-lg border border-destructive p-4 text-sm">
			{#if failure === 'throttled'}
				<p class="font-bold">{m['dayMember.throttledTitle']()}</p>
				<p>{m['dayMember.throttledBody']()}</p>
			{:else}
				<p>{m['dayMember.deleteFailed']()}</p>
			{/if}
		</div>
	{/if}

	<details
		bind:open={asking}
		ontoggle={(event) => {
			if (event.currentTarget.open) question?.focus();
		}}
	>
		<summary
			bind:this={trigger}
			class={cn(
				buttonVariants({ variant: 'outline' }),
				'min-h-11 w-full cursor-pointer list-none sm:w-auto [&::-webkit-details-marker]:hidden'
			)}
		>
			{m['dayMember.deleteButton']()}
		</summary>
		<div class="mt-3 space-y-3 rounded-lg border-2 border-destructive bg-card p-4">
			<h2 bind:this={question} tabindex="-1" class="text-lg font-extrabold">
				{m['dayMember.deleteQuestion']()}
			</h2>
			<p class="text-sm">{m['dayMember.deleteConsequences']()}</p>
			<p class="text-sm">{m['dayMember.deleteHashNote']()}</p>
			<div class="flex flex-col gap-2 sm:flex-row">
				<!-- The action keeps ?token=, so the POST works without JavaScript. -->
				<form
					method="POST"
					action="?token={encodeURIComponent(token)}"
					use:enhance={({ cancel }) => {
						if (isSubmitting) return cancel();
						isSubmitting = true;
						return async ({ update }) => {
							try {
								// invalidateAll: false, so that a failed delete keeps the ticket
								// even when reading it again would fail too.
								await update({ reset: false, invalidateAll: false });
							} finally {
								isSubmitting = false;
							}
						};
					}}
				>
					<!-- aria-disabled, not disabled: focus stays on the button. -->
					<Button
						type="submit"
						variant="destructive"
						aria-disabled={isSubmitting}
						class="min-h-11 w-full gap-2 aria-disabled:opacity-60"
					>
						{#if isSubmitting}
							<Loader2 class="h-4 w-4 animate-spin" aria-hidden="true" />
							{m['dayMember.deleting']()}
						{:else}
							{m['dayMember.deleteConfirm']()}
						{/if}
					</Button>
				</form>
				<!-- eslint-disable svelte/no-navigation-without-resolve -- empty href: the current page, with no token in the markup -->
				<!-- svelte-ignore a11y_invalid_attribute -->
				<a
					href=""
					data-sveltekit-reload
					class={cn(buttonVariants({ variant: 'outline' }), 'min-h-11')}
					onclick={keepTicket}
				>
					{m['dayMember.deleteCancel']()}
				</a>
				<!-- eslint-enable svelte/no-navigation-without-resolve -->
			</div>
		</div>
	</details>
</div>
