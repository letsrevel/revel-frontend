<script lang="ts">
	import { tick } from 'svelte';
	import * as m from '$lib/paraglide/messages.js';
	import PageHeader from '$lib/components/common/PageHeader.svelte';
	import TransferStartForm, {
		type StartFormState
	} from '$lib/components/organization/ownership-transfer/TransferStartForm.svelte';
	import TransferStatusCard from '$lib/components/organization/ownership-transfer/TransferStatusCard.svelte';
	import type { ActionData, PageData } from './$types';

	interface Props {
		data: PageData;
		form?: ActionData;
	}
	const { data, form = null }: Props = $props();

	const startState = $derived<StartFormState | null>(
		form && form.action === 'start' && !('started' in form) ? (form as StartFormState) : null
	);
	const cancelError = $derived(
		form && form.action === 'cancel' && 'error' in form ? form.error : null
	);
	// The result text of the last successful action, and its focus target (below).
	// Kept here, not in the form, because the form unmounts when the open transfer appears.
	const statusMessage = $derived(
		form && 'started' in form
			? m['ownershipTransfer.owner.started']()
			: form && 'cancelled' in form
				? m['ownershipTransfer.owner.cancelled']()
				: ''
	);

	// The control the user activated unmounts on success (the start form, or the
	// status card with its cancel button), so focus moves to the result message.
	// The message is the announcement: it is a focus target, not a live region,
	// so a screen reader reads it once.
	let statusEl = $state<HTMLElement | null>(null);
	$effect(() => {
		if (!form || !statusMessage) return;
		void tick().then(() => statusEl?.focus());
	});
</script>

<svelte:head>
	<title
		>{m['ownershipTransfer.owner.pageTitle']({ organizationName: data.organization.name })}</title
	>
	<meta name="robots" content="noindex, nofollow" />
</svelte:head>

<div class="space-y-6 px-4 md:px-0">
	<PageHeader
		volume="studio"
		kicker={data.organization.name}
		title={m['ownershipTransfer.owner.title']()}
		subtitle={m['ownershipTransfer.owner.subtitle']()}
	/>

	{#if statusMessage}
		<p
			bind:this={statusEl}
			tabindex="-1"
			class="rounded-md border border-border bg-muted/40 p-3 text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
			data-testid="transfer-status-message"
		>
			{statusMessage}
		</p>
	{/if}

	{#if data.loadError}
		<p
			role="alert"
			class="rounded-md border border-destructive/50 p-3 text-sm text-destructive"
			data-testid="transfer-load-error"
		>
			{m['ownershipTransfer.owner.loadError']({ reason: data.loadError })}
		</p>
	{:else if data.transfer}
		<TransferStatusCard transfer={data.transfer} {cancelError} />
	{:else}
		<section class="space-y-3 rounded-lg border border-border bg-card p-6 shadow-sm">
			<h2 class="text-lg font-bold">{m['ownershipTransfer.owner.stepsHeading']()}</h2>
			<ol class="list-decimal space-y-1 pl-5 text-sm">
				<li>{m['ownershipTransfer.owner.stepConfirm']()}</li>
				<li>{m['ownershipTransfer.owner.stepOffer']()}</li>
				<li>{m['ownershipTransfer.owner.stepWait']()}</li>
			</ol>
			<p class="text-sm text-muted-foreground">{m['ownershipTransfer.legal.allStripe']()}</p>
		</section>
		<TransferStartForm totpActive={data.totpActive} form={startState} />
	{/if}
</div>
