<script lang="ts">
	import { enhance, applyAction } from '$app/forms';
	import { page } from '$app/state';
	import { onMount } from 'svelte';
	import { AlertTriangle, CheckCircle, Loader2 } from '@lucide/svelte';
	import * as m from '$lib/paraglide/messages.js';
	import AuthBandLayout from '$lib/components/auth/AuthBandLayout.svelte';
	import { resolve } from '$app/paths';
	import { stripTokenFromAddressBar } from '$lib/utils/ownership-transfer-link';
	import type { LinkActionData } from '$lib/server/ownership-transfer-link';

	/**
	 * One-button page of an emailed ownership transfer link (confirm or cancel).
	 * Nothing happens on load: the button posts the form action.
	 */
	interface Props {
		/** Name of the form action (`?/confirm` or `?/cancel`). */
		action: 'confirm' | 'cancel';
		title: string;
		intro: string;
		submitLabel: string;
		successTitle: string;
		successBody: string;
		form: LinkActionData | null | undefined;
	}

	const { action, title, intro, submitLabel, successTitle, successBody, form }: Props = $props();

	// Read once, kept in a plain constant (the address bar is stripped after mount) and a hidden field only; never stored anywhere else.
	const token = page.url.searchParams.get('token')?.trim() ?? '';
	let isSubmitting = $state(false);

	onMount(() => stripTokenFromAddressBar(page.url));

	const success = $derived(form?.success === true);
	const errorMessage = $derived(form?.error ?? null);
</script>

<svelte:head>
	<meta name="robots" content="noindex, nofollow" />
</svelte:head>

{#snippet okChip()}
	<span
		aria-hidden="true"
		class="flex h-16 w-16 -rotate-2 items-center justify-center rounded-2xl bg-success text-success-foreground shadow-poster"
	>
		<CheckCircle class="h-8 w-8" />
	</span>
{/snippet}

{#snippet warnChip()}
	<span
		aria-hidden="true"
		class="flex h-16 w-16 -rotate-2 items-center justify-center rounded-2xl bg-poster-amber text-poster-ink shadow-poster"
	>
		<AlertTriangle class="h-8 w-8" />
	</span>
{/snippet}

{#if success}
	<AuthBandLayout width="lg" focusTitle chip={okChip} title={successTitle} subtitle={successBody}>
		<div class="rounded-lg border-2 border-border bg-card p-6 text-center shadow-poster">
			<a
				href={resolve('/(public)', {})}
				class="inline-flex h-10 items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90 focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2"
			>
				{m['ownershipTransfer.link.homeCta']()}
			</a>
		</div>
	</AuthBandLayout>
{:else if !token && !errorMessage}
	<AuthBandLayout
		width="lg"
		chip={warnChip}
		title={m['ownershipTransfer.link.missingTitle']()}
		subtitle={m['ownershipTransfer.link.missingBody']()}
	>
		<div class="rounded-lg border-2 border-border bg-card p-6 text-center shadow-poster">
			<a
				href={resolve('/(public)', {})}
				class="inline-flex h-10 items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium transition-colors hover:bg-accent hover:text-accent-foreground focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2"
			>
				{m['ownershipTransfer.link.homeCta']()}
			</a>
		</div>
	</AuthBandLayout>
{:else}
	<AuthBandLayout width="lg" {title} subtitle={intro}>
		<div class="space-y-4 rounded-lg border-2 border-border bg-card p-6 shadow-poster">
			{#if errorMessage}
				<div role="alert" class="rounded-md border border-destructive bg-destructive/10 p-4">
					<p class="text-sm font-medium text-destructive">{errorMessage}</p>
				</div>
				{#if !token}
					<p class="text-sm text-muted-foreground">{m['ownershipTransfer.link.reopenHint']()}</p>
				{/if}
			{/if}
			{#if token}
				<form
					method="POST"
					action="?/{action}"
					use:enhance={({ cancel }) => {
						if (isSubmitting) {
							cancel();
							return;
						}
						isSubmitting = true;
						return async ({ result }) => {
							isSubmitting = false;
							// No invalidation: the load would run again without the token.
							await applyAction(result);
						};
					}}
				>
					<input type="hidden" name="token" value={token} />
					<button
						type="submit"
						disabled={isSubmitting}
						class="inline-flex h-10 w-full items-center justify-center gap-2 rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90 focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
					>
						{#if isSubmitting}
							<Loader2 class="h-4 w-4 animate-spin" aria-hidden="true" />
							<span>{m['ownershipTransfer.link.working']()}</span>
						{:else}
							<span>{submitLabel}</span>
						{/if}
					</button>
				</form>
			{/if}
		</div>
	</AuthBandLayout>
{/if}
