<script lang="ts">
	import { FileDown } from '@lucide/svelte';
	import { buttonVariants } from '$lib/components/ui/button';
	import type { WaitingPass } from '$lib/server/day-member-pass';
	import { getLocale } from '$lib/paraglide/runtime.js';
	import { cn } from '$lib/utils/cn';
	import * as m from '$lib/paraglide/messages.js';

	/**
	 * The files of the ticket as plain links. The buyer's buttons fetch with a
	 * login; this person has none, and the page must work without JavaScript.
	 * `external` keeps the SvelteKit router away; `noreferrer`, because the
	 * token is in the URL of this page.
	 */
	interface Props {
		pass: Pick<WaitingPass, 'pdfUrl' | 'appleWalletUrl' | 'googleWalletUrl'>;
	}
	const { pass }: Props = $props();

	// Official badge artwork, never restyled; one file for each app locale.
	const locale = getLocale();
	const wallets = $derived([
		{
			url: pass.appleWalletUrl,
			src: `/wallet/apple-wallet-badge-${locale}.svg`,
			label: m['addToWallet.addToAppleWallet']()
		},
		{
			url: pass.googleWalletUrl,
			src: `/wallet/google-wallet-badge-${locale}.svg`,
			label: m['addToGoogleWallet.label']()
		}
	]);
</script>

<!-- eslint-disable svelte/no-navigation-without-resolve -- external http(s) links, checked server-side -->
<div class="flex flex-wrap items-center justify-center gap-3 empty:hidden">
	{#each wallets as { url, src, label } (src)}
		{#if url}
			<a
				href={url}
				rel="external noreferrer"
				class="inline-flex rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
			>
				<img {src} alt={label} class="h-12 w-auto" draggable="false" />
			</a>
		{/if}
	{/each}
	{#if pass.pdfUrl}
		<a
			href={pass.pdfUrl}
			rel="external noreferrer"
			class={cn(buttonVariants({ variant: 'outline' }), 'min-h-11 gap-2')}
		>
			<FileDown class="h-4 w-4" aria-hidden="true" />
			{m['downloadPdf.download']()}
		</a>
	{/if}
</div>
<!-- eslint-enable svelte/no-navigation-without-resolve -->
