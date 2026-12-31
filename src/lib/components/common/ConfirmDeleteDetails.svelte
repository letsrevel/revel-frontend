<script lang="ts">
	import { untrack, type Snippet } from 'svelte';
	import { enhance } from '$app/forms';
	import { Loader2 } from '@lucide/svelte';
	import { Button, buttonVariants } from '$lib/components/ui/button';
	import { cn } from '$lib/utils/cn';

	type Failure = 'throttled' | 'error';

	interface Props {
		token: string;
		/** The answer of the last attempt, when it left the data in place. */
		failure: Failure | null;
		/** Already-translated texts. */
		triggerText: string;
		question: string;
		confirmText: string;
		busyText: string;
		keepText: string;
		consequences: Snippet;
		failureText: Snippet<[Failure]>;
	}
	const {
		token,
		failure,
		triggerText,
		question,
		confirmText,
		busyText,
		keepText,
		consequences,
		failureText
	}: Props = $props();

	// A native <details> asks the question without JavaScript too. A POST that
	// failed without JavaScript renders with the question still open.
	let asking = $state(untrack(() => failure !== null));
	let isSubmitting = $state(false);
	/** The POST did not reach our own server. */
	let unreachable = $state(false);
	let trigger = $state<HTMLElement | null>(null);
	let heading = $state<HTMLHeadingElement | null>(null);

	const shown = $derived(unreachable ? 'error' : failure);

	function keep(event: MouseEvent): void {
		// Without JavaScript the empty href reloads the page, which closes the question.
		event.preventDefault();
		asking = false;
		trigger?.focus();
	}
</script>

<div class="space-y-3">
	<!-- Gone while the request runs, so that the same failure is announced again. -->
	{#if shown && !isSubmitting}
		<div role="alert" class="rounded-lg border border-destructive p-4 text-sm">
			{@render failureText(shown)}
		</div>
	{/if}

	<details
		bind:open={asking}
		ontoggle={(event) => {
			if (event.currentTarget.open) heading?.focus();
		}}
	>
		<summary
			bind:this={trigger}
			class={cn(
				buttonVariants({ variant: 'outline' }),
				'min-h-11 w-full cursor-pointer list-none sm:w-auto [&::-webkit-details-marker]:hidden'
			)}
		>
			{triggerText}
		</summary>
		<div class="mt-3 space-y-3 rounded-lg border-2 border-destructive bg-card p-4">
			<h2 bind:this={heading} tabindex="-1" class="text-lg font-extrabold">
				{question}
			</h2>
			{@render consequences()}
			<div class="flex flex-col gap-2 sm:flex-row">
				<!-- The action keeps ?token=, so the POST works without JavaScript. -->
				<form
					method="POST"
					action="?token={encodeURIComponent(token)}"
					use:enhance={({ cancel }) => {
						if (isSubmitting) return cancel();
						isSubmitting = true;
						unreachable = false;
						return async ({ result, update }) => {
							try {
								// An `error` result would replace the page.
								if (result.type === 'error') unreachable = true;
								// invalidateAll: false, so that a failed delete keeps the page
								// even when reading the data again would fail too.
								else await update({ reset: false, invalidateAll: false });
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
							{busyText}
						{:else}
							{confirmText}
						{/if}
					</Button>
				</form>
				<!-- eslint-disable svelte/no-navigation-without-resolve -- empty href: the current page, with no token in the markup -->
				<!-- svelte-ignore a11y_invalid_attribute -->
				<a
					href=""
					data-sveltekit-reload
					class={cn(buttonVariants({ variant: 'outline' }), 'min-h-11')}
					onclick={keep}
				>
					{keepText}
				</a>
				<!-- eslint-enable svelte/no-navigation-without-resolve -->
			</div>
		</div>
	</details>
</div>
