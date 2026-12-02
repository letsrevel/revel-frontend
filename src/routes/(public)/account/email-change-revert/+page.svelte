<script lang="ts">
	import { enhance, applyAction } from '$app/forms';
	import type { ActionResult } from '@sveltejs/kit';
	import { page } from '$app/stores';
	import { loginHref } from '$lib/utils/safe-redirect';
	import { resolve } from '$app/paths';
	import { AlertTriangle, CheckCircle, Loader2, Mail } from '@lucide/svelte';
	import * as m from '$lib/paraglide/messages.js';
	import { authStore } from '$lib/stores/auth.svelte';
	import type { ActionData } from './$types';
	import AuthBandLayout from '$lib/components/auth/AuthBandLayout.svelte';

	interface Props {
		form: ActionData;
	}

	const { form }: Props = $props();

	const token = $derived($page.url.searchParams.get('token') ?? '');
	const success = $derived(form?.success === true);
	const errors = $derived((form?.errors ?? {}) as Record<string, string>);

	let isSubmitting = $state(false);

	const formErrorMessage = $derived.by(() => {
		const key = errors.form;
		if (!key) return null;
		if (key === 'invalid') return m['emailChangeRevert.error_invalid']();
		if (key === 'expired') return m['emailChangeRevert.error_expired']();
		if (key === 'used') return m['emailChangeRevert.error_used']();
		if (key === 'emailTaken') return m['emailChangeRevert.error_emailTaken']();
		if (key === 'throttled') return m['emailChangeRevert.error_throttled']();
		return m['emailChangeRevert.error_generic']();
	});

	// Every session ended server-side and the cookies are gone: drop the
	// in-memory auth state of this tab as well.
	async function afterRevert(result: ActionResult): Promise<void> {
		if (result.type !== 'success') return;
		await authStore.logout();
	}
</script>

<svelte:head>
	<title>{m['emailChangeRevert.pageTitle']()}</title>
	<meta name="description" content={m['emailChangeRevert.metaDescription']()} />
	<meta name="robots" content="noindex,nofollow" />
</svelte:head>

{#snippet successChip()}
	<span
		aria-hidden="true"
		class="flex h-16 w-16 -rotate-2 items-center justify-center rounded-2xl bg-success text-success-foreground shadow-poster"
	>
		<CheckCircle class="h-8 w-8" />
	</span>
{/snippet}

{#snippet invalidChip()}
	<span
		aria-hidden="true"
		class="flex h-16 w-16 -rotate-2 items-center justify-center rounded-2xl bg-poster-amber text-poster-ink shadow-poster"
	>
		<AlertTriangle class="h-8 w-8" />
	</span>
{/snippet}

{#snippet confirmChip()}
	<span
		aria-hidden="true"
		class="flex h-16 w-16 -rotate-2 items-center justify-center rounded-2xl bg-poster-purple text-poster-white shadow-poster"
	>
		<Mail class="h-8 w-8" />
	</span>
{/snippet}

{#if success}
	<AuthBandLayout
		width="lg"
		status
		chip={successChip}
		title={m['emailChangeRevert.success_heading']()}
		subtitle={m['emailChangeRevert.success_body']()}
	>
		<div class="space-y-4 rounded-lg border-2 border-border bg-card p-6 shadow-poster">
			<ul class="space-y-2 text-sm text-muted-foreground">
				<li class="flex gap-2">
					<span aria-hidden="true">•</span>
					<span>{m['emailChangeRevert.success_devices']()}</span>
				</li>
				<li class="flex gap-2">
					<span aria-hidden="true">•</span>
					<span>{m['emailChangeRevert.success_telegram']()}</span>
				</li>
			</ul>
			<div class="text-center">
				<!-- eslint-disable svelte/no-navigation-without-resolve -- loginHref() wraps resolve(); it only appends the query -->
				<a
					href={loginHref(null)}
					class="inline-flex h-10 items-center justify-center gap-2 rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90 focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2"
				>
					{m['emailChangeRevert.success_cta']()}
				</a>
				<!-- eslint-enable svelte/no-navigation-without-resolve -->
			</div>
		</div>
	</AuthBandLayout>
{:else if !token}
	<AuthBandLayout
		width="lg"
		chip={invalidChip}
		title={m['emailChangeRevert.invalidLink_heading']()}
		subtitle={m['emailChangeRevert.invalidLink_body']()}
	/>
{:else}
	<AuthBandLayout
		width="lg"
		chip={confirmChip}
		title={m['emailChangeRevert.confirm_heading']()}
		subtitle={m['emailChangeRevert.confirm_intro']()}
	>
		<div
			class="rounded-lg border-2 border-highlight/40 bg-highlight/20 p-6 shadow-poster dark:border-highlight/50 dark:bg-highlight/25"
			role="region"
			aria-labelledby="emailChangeRevert_warning_title"
		>
			<div class="flex items-start gap-3">
				<AlertTriangle
					class="mt-0.5 h-5 w-5 flex-shrink-0 text-highlight-foreground dark:text-highlight"
					aria-hidden="true"
				/>
				<div class="flex-1 space-y-2">
					<h2 id="emailChangeRevert_warning_title" class="font-bold text-foreground">
						{m['emailChangeRevert.confirm_warningTitle']()}
					</h2>
					<p class="text-sm text-muted-foreground">
						{m['emailChangeRevert.confirm_warningBody']()}
					</p>
				</div>
			</div>
		</div>

		{#if formErrorMessage}
			<div role="alert" class="rounded-md border border-destructive bg-destructive/10 p-4">
				<p class="text-sm font-medium text-destructive">{formErrorMessage}</p>
			</div>
		{/if}

		<!-- The action reads the hidden `token` field. The query copy only keeps the
		     page on its token after a submit without JavaScript. -->
		<form
			method="POST"
			action="?/revert&token={encodeURIComponent(token)}"
			use:enhance={({ cancel }) => {
				if (isSubmitting) {
					cancel();
					return;
				}
				isSubmitting = true;
				return async ({ result }) => {
					isSubmitting = false;
					await applyAction(result);
					await afterRevert(result);
				};
			}}
			class="space-y-4"
		>
			<input type="hidden" name="token" value={token} />
			<div class="flex gap-3">
				<a
					href={resolve('/(public)', {})}
					class="inline-flex h-10 flex-1 items-center justify-center gap-2 rounded-md border border-input bg-background px-4 py-2 text-sm font-medium transition-colors hover:bg-accent hover:text-accent-foreground focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2"
				>
					{m['emailChangeRevert.confirm_cancel']()}
				</a>
				<button
					type="submit"
					disabled={isSubmitting}
					class="inline-flex h-10 flex-1 items-center justify-center gap-2 rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90 focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
				>
					{#if isSubmitting}
						<Loader2 class="h-4 w-4 animate-spin" aria-hidden="true" />
						<span>{m['emailChangeRevert.confirm_submitting']()}</span>
					{:else}
						<span>{m['emailChangeRevert.confirm_submit']()}</span>
					{/if}
				</button>
			</div>
		</form>
	</AuthBandLayout>
{/if}
