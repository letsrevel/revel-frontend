<script lang="ts">
	import { page } from '$app/state';
	import { resolve } from '$app/paths';
	import { onMount } from 'svelte';
	import { AlertTriangle, CheckCircle } from '@lucide/svelte';
	import * as m from '$lib/paraglide/messages.js';
	import AuthBandLayout from '$lib/components/auth/AuthBandLayout.svelte';
	import OfferAcceptForm from '$lib/components/ownership-transfer/OfferAcceptForm.svelte';
	import OfferDecline from '$lib/components/ownership-transfer/OfferDecline.svelte';
	import { loginHref, withReturnUrl } from '$lib/utils/safe-redirect';
	import { formatDate, formatDateTime } from '$lib/utils/date';
	import { stripTokenFromAddressBar } from '$lib/utils/ownership-transfer-link';
	import type { LinkActionData } from '$lib/server/ownership-transfer-link';
	import type { OfferPageState } from './+page.server';

	interface Props {
		data: OfferPageState;
		form: LinkActionData | null | undefined;
	}

	const { data, form }: Props = $props();

	// Read once, kept in a plain constant (the address bar is stripped after mount) and hidden fields only; never stored anywhere else.
	const token = page.url.searchParams.get('token')?.trim() ?? '';

	onMount(() => stripTokenFromAddressBar(page.url));

	// House decision: invite tokens stay in the returnUrl so sign-in lands back here.
	const returnUrl = $derived(`${page.url.pathname}?token=${encodeURIComponent(token)}`);
	const signInHref = $derived(loginHref(returnUrl));
	const registerHref = $derived(withReturnUrl(resolve('/(public)/register', {}), returnUrl));

	// One request at a time: the accept and decline forms share this lock.
	let busy = $state(false);

	const accepted = $derived(form?.done === 'accepted');
	const declined = $derived(form?.done === 'declined');
	// A session that ended during the form: the page switches to the signed-out view.
	const signedIn = $derived(data.signedIn && form?.signInRequired !== true);
	const offer = $derived(data.state === 'ready' ? data.offer : null);
	const leaves = $derived(offer?.previous_owner_role === 'leave');
	const expiresOn = $derived(offer?.expires_at ? formatDate(offer.expires_at) : null);
	const completesOn = $derived(form?.completesAt ? formatDateTime(form.completesAt) : null);
</script>

<svelte:head>
	<title>{m['ownershipTransfer.offer.pageTitle']()}</title>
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

{#if accepted}
	<AuthBandLayout
		width="lg"
		focusTitle
		chip={okChip}
		title={m['ownershipTransfer.offer.acceptedTitle']()}
		subtitle={m['ownershipTransfer.offer.acceptedBody']()}
	>
		<div class="space-y-4 rounded-lg border-2 border-border bg-card p-6 shadow-poster">
			<p class="text-sm">
				{completesOn
					? m['ownershipTransfer.legal.completesOn']({ date: completesOn })
					: m['ownershipTransfer.legal.waiting']()}
			</p>
			<a
				href={resolve('/(auth)/account/ownership-transfers', {})}
				class="inline-flex h-10 items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90 focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2"
			>
				{m['ownershipTransfer.offer.myTransfersCta']()}
			</a>
		</div>
	</AuthBandLayout>
{:else if declined}
	<AuthBandLayout
		width="lg"
		focusTitle
		chip={okChip}
		title={m['ownershipTransfer.offer.declinedTitle']()}
		subtitle={m['ownershipTransfer.offer.declinedBody']()}
	/>
{:else if (data.state === 'missing' || !token) && form?.error}
	<!-- No-JS re-render of a failed action: the token is gone from the URL, so show the real error. -->
	<AuthBandLayout width="lg" chip={warnChip} title={m['ownershipTransfer.link.errorTitle']()}>
		<div role="alert" class="rounded-lg border-2 border-destructive bg-destructive/10 p-6">
			<p class="text-sm font-medium text-destructive">{form.error}</p>
		</div>
		<p class="mt-4 text-sm text-muted-foreground">{m['ownershipTransfer.link.reopenHint']()}</p>
	</AuthBandLayout>
{:else if data.state === 'missing' || !token}
	<AuthBandLayout
		width="lg"
		chip={warnChip}
		title={m['ownershipTransfer.link.missingTitle']()}
		subtitle={m['ownershipTransfer.link.missingBody']()}
	/>
{:else if data.state === 'error'}
	<AuthBandLayout
		width="lg"
		chip={warnChip}
		title={m['ownershipTransfer.link.invalidTitle']()}
		subtitle={data.message}
	/>
{:else if offer}
	<AuthBandLayout
		width="lg"
		title={m['ownershipTransfer.offer.title']()}
		subtitle={offer.from_name
			? m['ownershipTransfer.offer.intro']({
					from_name: offer.from_name,
					organization: offer.organization.name
				})
			: m['ownershipTransfer.offer.introAnonymous']({ organization: offer.organization.name })}
	>
		<div class="space-y-5 rounded-lg border-2 border-border bg-card p-4 shadow-poster sm:p-6">
			<div class="flex items-center gap-3">
				{#if offer.organization.logo}
					<img
						src={offer.organization.logo}
						alt={m['ownershipTransfer.offer.logoAlt']({ organization: offer.organization.name })}
						class="h-12 w-12 rounded-md object-cover"
					/>
				{/if}
				<p class="text-lg font-bold">{offer.organization.name}</p>
			</div>

			<ul class="list-disc space-y-2 pl-5 text-sm text-muted-foreground">
				<li>
					{leaves
						? m['ownershipTransfer.legal.leaves']()
						: m['ownershipTransfer.legal.staysStaff']()}
				</li>
				<li>{m['ownershipTransfer.legal.recipientStripe']()}</li>
				<li>{m['ownershipTransfer.legal.coolingOff']()}</li>
				{#if expiresOn}
					<li>{m['ownershipTransfer.offer.expiresOn']({ date: expiresOn })}</li>
				{/if}
			</ul>

			{#if signedIn}
				<OfferAcceptForm
					{token}
					integrations={offer.connected_integrations}
					integrationsForced={leaves}
					totpActive={data.totpActive}
					{form}
					bind:busy
				/>
			{:else}
				<div class="space-y-3">
					<h2 class="text-lg font-bold">{m['ownershipTransfer.offer.signedOutTitle']()}</h2>
					<p class="text-sm text-muted-foreground">
						{form?.signInRequired
							? m['ownershipTransfer.offer.signInRequired']()
							: m['ownershipTransfer.offer.signedOutBody']()}
					</p>
					<div class="flex flex-col gap-3 sm:flex-row">
						<!-- eslint-disable svelte/no-navigation-without-resolve -- loginHref() and withReturnUrl() wrap resolve(); they only append the query -->
						<a
							href={signInHref}
							class="inline-flex h-10 flex-1 items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90 focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2"
						>
							{m['ownershipTransfer.offer.signIn']()}
						</a>
						<a
							href={registerHref}
							class="inline-flex h-10 flex-1 items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium transition-colors hover:bg-accent hover:text-accent-foreground focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2"
						>
							{m['ownershipTransfer.offer.register']()}
						</a>
						<!-- eslint-enable svelte/no-navigation-without-resolve -->
					</div>
				</div>
			{/if}

			<div class="border-t border-border pt-4">
				<OfferDecline {token} {form} bind:busy />
			</div>
		</div>
	</AuthBandLayout>
{/if}
