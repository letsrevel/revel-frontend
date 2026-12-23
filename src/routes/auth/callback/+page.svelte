<script lang="ts">
	import { onMount } from 'svelte';
	import { resolve } from '$app/paths';
	import * as m from '$lib/paraglide/messages.js';
	import { enhance } from '$app/forms';
	import OtpChallengeStep from '$lib/components/auth/OtpChallengeStep.svelte';
	import { Button } from '$lib/components/ui/button';
	import { TOKEN_PAGE_REFERRER_POLICY } from '$lib/utils/referrer-policy';
	import type { ActionData, PageData } from './$types';

	interface Props {
		data: PageData;
		form: ActionData;
	}

	const { data, form }: Props = $props();

	const codeError = $derived(form?.errors?.code ?? null);
	// The card comes from the load, or from the `exchange` action when the session
	// changed between the card and the click (the action's card wins).
	const confirm = $derived(
		form && 'confirm' in form && form.confirm ? form.confirm : (data.confirm ?? null)
	);
	// The challenge comes from the load (flow cookie present) or from the `exchange` action.
	const otp = $derived(form && 'otp' in form && form.otp ? form.otp : (data.otp ?? null));
	let submitting = $state(false);

	// The OIDC token in the address bar is spent: take it out of the history entry.
	// Raw history API on purpose: $app/navigation's replaceState throws in DEV
	// when called from onMount before the router is initialized.
	onMount(() => {
		if (data.otp || data.confirm)
			window.history.replaceState(window.history.state, '', resolve('/auth/callback', {}));
	});
</script>

<svelte:head>
	<!-- The hand-off token is in the URL: send at most the origin as referrer. -->
	<meta name="referrer" content={TOKEN_PAGE_REFERRER_POLICY} />
	<meta name="robots" content="noindex" />
</svelte:head>

<main id="main-content" class="container mx-auto max-w-md px-4 py-16">
	{#if otp}
		<OtpChallengeStep
			action="?/otp"
			hidden={{ tempToken: otp.tempToken, returnUrl: otp.returnUrl }}
			intro={m['otpChallenge.oidcIntro']()}
			error={codeError}
		/>
	{:else if confirm}
		<div class="space-y-4 text-center">
			<h1 class="text-2xl font-extrabold tracking-tight">{m['authLinks.oidcTitle']()}</h1>
			<p class="text-muted-foreground">{m['authLinks.oidcBody']()}</p>
			{#if confirm.currentEmail !== null}
				<p class="rounded-md border border-border bg-muted p-3 text-sm text-foreground">
					{confirm.currentEmail
						? m['authLinks.signedInAs']({ email: confirm.currentEmail })
						: m['authLinks.signedIn']()}
				</p>
			{/if}
			<form
				method="POST"
				action="?/exchange"
				use:enhance={() => {
					submitting = true;
					return async ({ update }) => {
						// No invalidateAll: the load would run again with no token in the URL
						// (it was stripped above) and send the user to the login error page,
						// instead of showing the code step the action returned.
						await update({ invalidateAll: false });
						submitting = false;
					};
				}}
			>
				<input type="hidden" name="token" value={confirm.token} />
				<input type="hidden" name="expectedUser" value={confirm.expectedUser} />
				<Button type="submit" class="w-full" disabled={submitting}>
					{submitting ? m['authLinks.continuing']() : m['authLinks.oidcButton']()}
				</Button>
			</form>
		</div>
	{:else}
		<!-- Unreachable: without a challenge or a confirm step the server load redirects. -->
		<p class="text-center">
			<a
				href={resolve('/(public)/login', {})}
				class="text-primary underline-offset-4 hover:underline"
			>
				{m['login.oidcCallbackFallbackLink']()}
			</a>
		</p>
	{/if}
</main>
