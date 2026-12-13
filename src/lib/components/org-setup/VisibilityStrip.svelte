<script lang="ts">
	import { resolve } from '$app/paths';
	import { invalidateAll } from '$app/navigation';
	import { tick } from 'svelte';
	import { createMutation } from '@tanstack/svelte-query';
	import { CheckCircle2, EyeOff } from '@lucide/svelte';
	import * as m from '$lib/paraglide/messages.js';
	import { Button } from '$lib/components/ui/button';
	import { organizationadmincoreUpdateOrganization } from '$lib/api/generated/sdk.gen';
	import { parseOrgVisibilityBelowLiveEvents } from '$lib/utils/org-visibility-error';
	import { orgVisibilityBelowLiveEventsMessage } from '$lib/utils/org-visibility-copy';
	import { isPageHidden } from '$lib/utils/org-setup-progress';
	import type { Visibility } from '$lib/api/generated/types.gen';

	interface Props {
		orgSlug: string;
		visibility: Visibility;
		accessToken: string;
		density?: 'full' | 'compact';
	}

	const { orgSlug, visibility, accessToken, density = 'full' }: Props = $props();

	/** Set only after a successful flip in this session; holds the value to undo to. */
	let flippedFrom = $state<Visibility | null>(null);
	let errorMessage = $state<string | null>(null);
	let undoButton = $state<HTMLElement | null>(null);
	let publicButton = $state<HTMLElement | null>(null);

	const publicPath = $derived(resolve('/(public)/org/[slug]', { slug: orgSlug }));
	const publicUrl = $derived(
		(typeof window === 'undefined' ? '' : window.location.origin) + publicPath
	);
	/** Visible link text: the URL without its protocol. */
	const displayUrl = $derived(publicUrl.replace(/^https?:\/\//, ''));

	/** A refusal the mutation already put into words; anything else (network) gets the generic copy. */
	class VisibilityRefused extends Error {}
	function refusalText(err: unknown): string {
		return err instanceof VisibilityRefused ? err.message : m['orgSetup.visibility.error']();
	}

	const update = createMutation(() => ({
		mutationFn: async (next: Visibility) => {
			// Body carries `visibility` ONLY: the backend applies exclude_unset.
			const res = await organizationadmincoreUpdateOrganization({
				path: { slug: orgSlug },
				headers: { Authorization: `Bearer ${accessToken}` },
				body: { visibility: next }
			});
			if (res.error) {
				// Lowering visibility would hide live events (#1470): same copy as org settings.
				const blocked = parseOrgVisibilityBelowLiveEvents(res.error);
				throw new VisibilityRefused(
					blocked ? orgVisibilityBelowLiveEventsMessage(blocked) : m['orgSetup.visibility.error']()
				);
			}
			return next;
		}
	}));

	async function makePublic(): Promise<void> {
		errorMessage = null;
		const previous = visibility;
		try {
			await update.mutateAsync('public');
		} catch (err) {
			errorMessage = refusalText(err);
			return;
		}
		flippedFrom = previous;
		// The Make public button unmounts; hand focus to Undo so it isn't lost to <body>.
		await tick();
		undoButton?.focus();
		await invalidateAll();
	}

	async function undo(): Promise<void> {
		const target = flippedFrom;
		if (!target) return;
		errorMessage = null;
		try {
			await update.mutateAsync(target);
		} catch (err) {
			errorMessage = refusalText(err);
			return;
		}
		flippedFrom = null;
		await invalidateAll();
		// Undo unmounts; the hidden strip (and its Make public button) is back.
		await tick();
		publicButton?.focus();
	}

	const hidden = $derived(isPageHidden(visibility));
	const compact = $derived(density === 'compact');
</script>

{#if flippedFrom !== null}
	<div
		class="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-success bg-card p-4"
	>
		<p class="flex items-center gap-2 text-sm font-semibold">
			<CheckCircle2 class="h-5 w-5 shrink-0 text-success" aria-hidden="true" />
			<span class="break-all">
				<span aria-hidden="true">{m['orgSetup.visibility.doneLead']()}</span>
				<!-- eslint-disable svelte/no-navigation-without-resolve -- absolute URL: origin + resolve()d path -->
				<a
					href={publicUrl}
					class="rounded-sm underline underline-offset-2 hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
				>
					{displayUrl}
				</a>
				<!-- eslint-enable svelte/no-navigation-without-resolve -->
			</span>
		</p>
		<Button
			bind:ref={undoButton}
			type="button"
			variant="outline"
			class="min-h-[44px]"
			disabled={update.isPending}
			onclick={undo}
		>
			{m['orgSetup.visibility.undo']()}
		</Button>
	</div>
	{#if errorMessage}
		<p role="alert" class="mt-2 text-sm text-destructive">{errorMessage}</p>
	{/if}
{:else if hidden}
	<div
		class="flex flex-col gap-3 rounded-xl border-2 border-highlight bg-card p-4 sm:flex-row sm:items-center sm:justify-between"
	>
		<div class="flex items-start gap-3">
			<span
				class="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-highlight text-highlight-foreground"
				aria-hidden="true"
			>
				<EyeOff class="h-5 w-5" />
			</span>
			<div>
				<h3 class="font-bold">{m['orgSetup.visibility.title']()}</h3>
				{#if !compact}
					<p class="mt-1 text-sm text-muted-foreground">{m['orgSetup.visibility.body']()}</p>
				{/if}
			</div>
		</div>
		<Button
			bind:ref={publicButton}
			type="button"
			variant="outline"
			class="min-h-[44px] shrink-0"
			disabled={update.isPending}
			onclick={makePublic}
		>
			{m['orgSetup.visibility.cta']()}
		</Button>
	</div>
	{#if errorMessage}
		<p role="alert" class="mt-2 text-sm text-destructive">{errorMessage}</p>
	{/if}
{/if}

<!--
	Always mounted: a live region must exist before its content changes to be announced.
	Kept LAST so its space-y margin (the parent section's gap) lands on an absolutely
	positioned sr-only node and never on the visible blocks above it.
	Carries only the success sentence (Undo is not announced with it).
-->
<p role="status" aria-live="polite" class="sr-only">
	{flippedFrom !== null ? m['orgSetup.visibility.done']({ url: publicUrl }) : ''}
</p>
