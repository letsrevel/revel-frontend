<script lang="ts">
	import { enhance, applyAction } from '$app/forms';
	import type { ActionResult } from '@sveltejs/kit';
	import { onMount, tick } from 'svelte';
	import { Loader2 } from '@lucide/svelte';
	import * as m from '$lib/paraglide/messages.js';
	import TwoFactorInput from '$lib/components/forms/TwoFactorInput.svelte';

	/**
	 * Second step of a sign-in that was answered with a temporary token: asks for
	 * the authenticator code and posts it, plus the hidden fields, to `action`.
	 * The temp token only ever lives in a hidden input of this form.
	 */
	interface Props {
		/** Form action, e.g. `?/otp`. */
		action: string;
		/** Hidden inputs to post (temp token, return target, ...). */
		hidden: Record<string, string>;
		/** Already-translated explanation under the heading; omit when the page already shows it. */
		intro?: string;
		heading?: string;
		/** Already-translated error for the code, or null. */
		error?: string | null;
		/** Called with every action result after it was applied. */
		onResult?: (result: ActionResult) => void | Promise<void>;
	}

	const { action, hidden, intro, heading, error = null, onResult }: Props = $props();

	let code = $state('');
	let isSubmitting = $state(false);
	let formEl: HTMLFormElement | undefined = $state();

	function focusCode(): void {
		formEl?.querySelector<HTMLInputElement>('input[inputmode="numeric"]')?.focus();
	}

	onMount(focusCode);
</script>

<form
	bind:this={formEl}
	method="POST"
	{action}
	use:enhance={({ cancel }) => {
		if (isSubmitting) {
			cancel();
			return;
		}
		isSubmitting = true;
		return async ({ result }) => {
			// Full page load, as on /login (#485): a client-side redirect after
			// sign-in leaves the navbar in its signed-out state. The form stays
			// disabled while the page loads, so the spent token is not posted again.
			if (result.type === 'redirect') {
				window.location.href = result.location;
				return;
			}
			isSubmitting = false;
			if (result.type === 'failure') code = '';
			await applyAction(result);
			if (result.type === 'failure' || result.type === 'error') {
				// The inputs were disabled during the submit, so focus fell to
				// <body>: put it back on the code once they are enabled again.
				await tick();
				focusCode();
			}
			await onResult?.(result);
		};
	}}
	class="space-y-6 rounded-lg border-2 border-border bg-card p-4 shadow-poster sm:p-6"
>
	{#each Object.entries(hidden) as [name, value] (name)}
		<input type="hidden" {name} {value} />
	{/each}

	<div class="space-y-2">
		<h2 class="text-lg font-bold">{heading ?? m['otpChallenge.heading']()}</h2>
		{#if intro}
			<p class="text-sm text-muted-foreground">{intro}</p>
		{/if}
	</div>

	<TwoFactorInput bind:value={code} disabled={isSubmitting} error={error ?? undefined} />

	<button
		type="submit"
		disabled={isSubmitting || code.length !== 6}
		class="inline-flex h-10 w-full items-center justify-center gap-2 rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90 focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
	>
		{#if isSubmitting}
			<Loader2 class="h-4 w-4 animate-spin" aria-hidden="true" />
			<span>{m['otpChallenge.submitting']()}</span>
		{:else}
			<span>{m['otpChallenge.submit']()}</span>
		{/if}
	</button>
</form>
