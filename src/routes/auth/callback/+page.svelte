<script lang="ts">
	import { onMount } from 'svelte';
	import { resolve } from '$app/paths';
	import * as m from '$lib/paraglide/messages.js';
	import OtpChallengeStep from '$lib/components/auth/OtpChallengeStep.svelte';
	import type { ActionData, PageData } from './$types';

	interface Props {
		data: PageData;
		form: ActionData;
	}

	const { data, form }: Props = $props();

	const codeError = $derived(form?.errors?.code ?? null);

	// The OIDC token in the address bar is spent: take it out of the history entry.
	// Raw history API on purpose: $app/navigation's replaceState throws in DEV
	// when called from onMount before the router is initialized.
	onMount(() => {
		if (data.otp)
			window.history.replaceState(window.history.state, '', resolve('/auth/callback', {}));
	});
</script>

<svelte:head>
	<meta name="referrer" content="no-referrer" />
	<meta name="robots" content="noindex" />
</svelte:head>

<main id="main-content" class="container mx-auto max-w-md px-4 py-16">
	{#if data.otp}
		<OtpChallengeStep
			action="?/otp"
			hidden={{ tempToken: data.otp.tempToken, returnUrl: data.otp.returnUrl }}
			intro={m['otpChallenge.oidcIntro']()}
			error={codeError}
		/>
	{:else}
		<!-- Unreachable: without a 2FA challenge the server load redirects. -->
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
