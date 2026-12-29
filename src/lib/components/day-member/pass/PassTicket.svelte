<script lang="ts">
	import { resolve } from '$app/paths';
	import { Card, CardContent } from '$lib/components/ui/card';
	import MarkdownContent from '$lib/components/common/MarkdownContent.svelte';
	import { formatDate, formatEventDate } from '$lib/utils/date';
	import type { WaitingPass } from '$lib/server/day-member-pass';
	import * as m from '$lib/paraglide/messages.js';
	import PassFiles from './PassFiles.svelte';
	import PassQrCode from './PassQrCode.svelte';

	interface Props {
		pass: WaitingPass;
	}
	const { pass }: Props = $props();

	const notice = $derived(
		pass.texts.length > 0
			? m['dayMember.checkInNotice']({ organization: pass.organizationName })
			: m['dayMember.checkInNoticeNoTexts']({ organization: pass.organizationName })
	);
	// Encoded, so that the address cannot add headers to the mail link.
	const contactHref = $derived(
		pass.contactEmail ? `mailto:${encodeURIComponent(pass.contactEmail).replace('%40', '@')}` : null
	);
</script>

<Card>
	<CardContent class="space-y-6 p-6 sm:p-8">
		<dl class="grid gap-4 sm:grid-cols-2">
			<div class="sm:col-span-2">
				<dt class="sr-only">{m['dayMember.kicker']()}</dt>
				<dd class="break-words text-xl font-extrabold">{pass.eventName}</dd>
			</div>
			<div>
				<dt class="text-sm font-medium text-muted-foreground">{m['dayMember.date']()}</dt>
				<dd>{formatEventDate(pass.eventStart, pass.eventTimezone)}</dd>
			</div>
			<div>
				<dt class="text-sm font-medium text-muted-foreground">{m['dayMember.ticketType']()}</dt>
				<dd class="break-words">{pass.tierName}</dd>
			</div>
			{#if pass.eventLocation || pass.eventLocationUrl}
				<div class="sm:col-span-2">
					<dt class="text-sm font-medium text-muted-foreground">{m['dayMember.location']()}</dt>
					{#if pass.eventLocation}
						<dd class="break-words">{pass.eventLocation}</dd>
					{/if}
					{#if pass.eventLocationUrl}
						<dd>
							<!-- eslint-disable svelte/no-navigation-without-resolve -- external http(s) map link, checked server-side -->
							<a
								href={pass.eventLocationUrl}
								target="_blank"
								rel="noopener noreferrer"
								class="inline-flex min-h-11 items-center text-primary underline underline-offset-4"
							>
								{m['dayMember.openMap']()}
							</a>
							<!-- eslint-enable svelte/no-navigation-without-resolve -->
						</dd>
					{/if}
				</div>
			{/if}
		</dl>

		<section class="flex flex-col items-center gap-3" aria-labelledby="pass-qr-title">
			<h2 id="pass-qr-title" class="text-lg font-extrabold">{m['dayMember.qrTitle']()}</h2>
			<PassQrCode dataUrl={pass.qrDataUrl} />
			<PassFiles {pass} />
		</section>

		<p class="rounded-lg border bg-muted p-4 text-sm">{notice}</p>

		{#if pass.texts.length > 0}
			<section class="space-y-3" aria-labelledby="pass-texts-title">
				<h2 id="pass-texts-title" class="text-lg font-extrabold">
					{m['dayMember.textsTitle']()}
				</h2>
				{#each pass.texts as text, index (index)}
					<MarkdownContent
						content={text}
						ariaLabel={pass.texts.length > 1
							? `${m['dayMember.textsTitle']()} ${index + 1}`
							: m['dayMember.textsTitle']()}
						class="rounded-lg border p-4"
					/>
				{/each}
			</section>
		{/if}

		<section class="space-y-3" aria-labelledby="pass-data-title">
			<h2 id="pass-data-title" class="text-lg font-extrabold">{m['dayMember.dataTitle']()}</h2>
			<dl class="space-y-2 text-sm">
				<div>
					<dt class="text-muted-foreground">{m['dayMember.dataName']()}</dt>
					<dd class="break-words font-medium">{pass.fullName}</dd>
				</div>
				<div>
					<dt class="text-muted-foreground">{m['dayMember.dataEmail']()}</dt>
					<dd class="break-all font-medium">{pass.email}</dd>
				</div>
			</dl>
			<p class="text-sm text-muted-foreground">
				{m['dayMember.dataDeleteAfter']({
					date: formatDate(pass.deleteAfter, pass.eventTimezone)
				})}
			</p>
		</section>

		<section class="space-y-3" aria-labelledby="pass-your-data-title">
			<h2 id="pass-your-data-title" class="text-lg font-extrabold">
				{m['dayMember.yourDataTitle']()}
			</h2>
			{#if pass.dataNotice}
				<MarkdownContent content={pass.dataNotice} ariaLabel={m['dayMember.yourDataTitle']()} />
			{/if}
			{#if contactHref}
				<p class="text-sm">
					<span class="block text-muted-foreground">{m['dayMember.contactLabel']()}</span>
					<!-- eslint-disable svelte/no-navigation-without-resolve -- mailto link -->
					<a
						href={contactHref}
						class="inline-flex min-h-11 items-center break-all text-primary underline underline-offset-4"
					>
						{pass.contactEmail}
					</a>
					<!-- eslint-enable svelte/no-navigation-without-resolve -->
				</p>
			{/if}
			<a
				href={resolve('/(public)/legal/privacy', {})}
				class="inline-flex min-h-11 items-center text-sm text-primary underline underline-offset-4"
			>
				{m['dayMember.privacyLink']()}
			</a>
		</section>
	</CardContent>
</Card>
