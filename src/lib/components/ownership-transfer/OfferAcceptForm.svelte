<script lang="ts">
	import { enhance, applyAction } from '$app/forms';
	import { Loader2 } from '@lucide/svelte';
	import * as m from '$lib/paraglide/messages.js';
	import TwoFactorInput from '$lib/components/forms/TwoFactorInput.svelte';
	import type { LinkActionData } from '$lib/server/ownership-transfer-link';

	interface Props {
		token: string;
		integrations: string[];
		/** The previous owner leaves: the integrations are disconnected, no choice. */
		integrationsForced: boolean;
		totpActive: boolean;
		form: LinkActionData | null | undefined;
		/** Shared with the decline form: one request at a time on the page. */
		busy?: boolean;
	}

	let {
		token,
		integrations,
		integrationsForced,
		totpActive,
		form,
		busy = $bindable(false)
	}: Props = $props();

	const uid = $props.id();
	const errorId = `${uid}-error`;
	const ackId = `${uid}-ack`;

	let isSubmitting = $state(false);
	let otp = $state('');
	let acknowledged = $state(false);

	// A wrong code also shows the field: the 2FA flag may not have loaded.
	const showOtp = $derived(totpActive || form?.code === 'invalid_otp');
	// A refused decline shows next to the decline button, not here.
	const errorMessage = $derived(form?.action === 'decline' ? null : (form?.error ?? null));
	const ackInvalid = $derived(form?.code === 'acknowledgement_required');
	const hasIntegrations = $derived(integrations.length > 0);
</script>

<form
	method="POST"
	action="?/accept"
	use:enhance={({ cancel }) => {
		if (busy) {
			cancel();
			return;
		}
		busy = true;
		isSubmitting = true;
		return async ({ result }) => {
			isSubmitting = false;
			busy = false;
			// The code is single use: clear it whatever the result.
			otp = '';
			// No invalidation: the load would run again without the token.
			await applyAction(result);
		};
	}}
	class="space-y-5"
>
	<input type="hidden" name="token" value={token} />
	{#if showOtp}
		<input type="hidden" name="otp" value={otp} />
	{/if}

	{#if errorMessage}
		<div
			id={errorId}
			role="alert"
			class="rounded-md border border-destructive bg-destructive/10 p-4"
		>
			<p class="text-sm font-medium text-destructive">{errorMessage}</p>
		</div>
	{/if}

	{#if hasIntegrations}
		{#if integrationsForced}
			<div class="space-y-1">
				<h2 class="text-sm font-bold">{m['ownershipTransfer.offer.integrationsLegend']()}</h2>
				<p class="text-sm text-muted-foreground">
					{m['ownershipTransfer.offer.integrationsIntro']({ list: integrations.join(', ') })}
				</p>
				<p class="text-sm text-muted-foreground">
					{m['ownershipTransfer.offer.integrationsForced']()}
				</p>
			</div>
		{:else}
			<fieldset class="space-y-2">
				<legend class="text-sm font-bold"
					>{m['ownershipTransfer.offer.integrationsLegend']()}</legend
				>
				<p class="text-sm text-muted-foreground">
					{m['ownershipTransfer.offer.integrationsIntro']({ list: integrations.join(', ') })}
				</p>
				<label class="flex items-center gap-2 text-sm">
					<input
						type="radio"
						name="integrations"
						value="keep"
						checked
						class="h-4 w-4 accent-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
					/>
					{m['ownershipTransfer.offer.integrationsKeep']()}
				</label>
				<label class="flex items-center gap-2 text-sm">
					<input
						type="radio"
						name="integrations"
						value="disconnect"
						class="h-4 w-4 accent-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
					/>
					{m['ownershipTransfer.offer.integrationsDisconnect']()}
				</label>
				<p class="text-xs text-muted-foreground">
					{m['ownershipTransfer.offer.integrationsHint']()}
				</p>
			</fieldset>
		{/if}
	{/if}

	{#if showOtp}
		<div class="space-y-2">
			<p class="text-sm font-bold" id="{uid}-otp-label">
				{m['ownershipTransfer.offer.otpLabel']()}
			</p>
			<p class="text-xs text-muted-foreground">{m['ownershipTransfer.offer.otpHelp']()}</p>
			<TwoFactorInput
				bind:value={otp}
				disabled={busy}
				invalid={form?.code === 'invalid_otp'}
				describedBy={form?.code === 'invalid_otp' ? errorId : undefined}
			/>
		</div>
	{/if}

	<label class="flex items-start gap-3 text-sm" for={ackId}>
		<input
			id={ackId}
			type="checkbox"
			name="acknowledge"
			bind:checked={acknowledged}
			required
			aria-invalid={ackInvalid ? 'true' : undefined}
			aria-describedby={ackInvalid ? errorId : undefined}
			class="mt-0.5 h-4 w-4 shrink-0 accent-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
		/>
		<span>{m['ownershipTransfer.offer.acknowledge']()}</span>
	</label>

	<button
		type="submit"
		disabled={busy}
		class="inline-flex h-10 w-full items-center justify-center gap-2 rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90 focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
	>
		{#if isSubmitting}
			<Loader2 class="h-4 w-4 animate-spin" aria-hidden="true" />
			<span>{m['ownershipTransfer.offer.accepting']()}</span>
		{:else}
			<span>{m['ownershipTransfer.offer.accept']()}</span>
		{/if}
	</button>
</form>
