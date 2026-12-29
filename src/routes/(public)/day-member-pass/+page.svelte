<script lang="ts">
	import { tick } from 'svelte';
	import { resolve } from '$app/paths';
	import { Hourglass, MailX, TriangleAlert } from '@lucide/svelte';
	import type { ActionData, PageData } from './$types';
	import { Button, buttonVariants } from '$lib/components/ui/button';
	import { Card, CardContent } from '$lib/components/ui/card';
	import EmptyState from '$lib/components/common/EmptyState.svelte';
	import PageHeader from '$lib/components/common/PageHeader.svelte';
	import DeleteMyData from '$lib/components/day-member/pass/DeleteMyData.svelte';
	import PassTicket from '$lib/components/day-member/pass/PassTicket.svelte';
	import { formatEventDate } from '$lib/utils/date';
	import { TOKEN_PAGE_REFERRER_POLICY } from '$lib/utils/referrer-policy';
	import * as m from '$lib/paraglide/messages.js';

	interface Props {
		data: PageData;
		form?: ActionData;
	}
	const { data, form }: Props = $props();

	const HEADING_ID = 'day-member-pass-result';

	const pass = $derived(data.pass);
	const result = $derived(form?.result);

	/** The answer of the DELETE wins over what `load` read before or after it. */
	const view = $derived(
		result === 'deleted' || result === 'confirmed' || result === 'not_found' ? result : pass.state
	);
	const failure = $derived(result === 'throttled' || result === 'error' ? result : null);
	// Event and organization; absent when `load` could not read the pass.
	const summary = $derived('eventName' in pass ? pass : null);

	const endTitle = $derived.by(() => {
		if (view === 'confirmed') return m['dayMember.confirmedTitle']();
		if (view === 'deleted') return m['dayMember.deletedTitle']();
		return m['dayMember.cancelledTitle']();
	});

	// The delete button is gone after the answer, so focus moves to the result.
	$effect(() => {
		if (result && !failure) {
			void tick().then(() => document.getElementById(HEADING_ID)?.focus());
		}
	});
</script>

<svelte:head>
	<title>{m['dayMember.pageTitle']()}</title>
	<!-- The token is in the URL: never index it, never send it as Referer. -->
	<meta name="robots" content="noindex,nofollow" />
	<meta name="referrer" content={TOKEN_PAGE_REFERRER_POLICY} />
</svelte:head>

<div class="container mx-auto max-w-2xl space-y-8 px-4 py-10 sm:py-14">
	{#if view === 'waiting' && pass.state === 'waiting'}
		<PageHeader
			volume="celebration"
			kicker={m['dayMember.kicker']()}
			title={m['dayMember.pageTitle']()}
			subtitle={m['dayMember.waitingSubtitle']({
				organization: pass.organizationName,
				event: pass.eventName
			})}
		/>
		<PassTicket {pass} />
		<DeleteMyData token={data.token} {failure} />
	{:else if view === 'confirmed' || view === 'deleted' || view === 'cancelled'}
		<PageHeader
			volume="celebration"
			kicker={m['dayMember.kicker']()}
			title={endTitle}
			titleAttrs={{ id: HEADING_ID, tabindex: -1 }}
		/>
		{#if view === 'deleted' || summary}
			<Card>
				<CardContent class="space-y-4 p-6 sm:p-8">
					{#if view === 'confirmed' && summary}
						<p>
							{m['dayMember.confirmedBody']({
								event: summary.eventName,
								organization: summary.organizationName
							})}
						</p>
						<Button
							href={resolve('/(public)/org/[slug]', { slug: summary.organizationSlug })}
							class="min-h-11"
						>
							{m['dayMember.contactOrganizer']({ organization: summary.organizationName })}
						</Button>
					{:else}
						<p>
							{view === 'deleted' ? m['dayMember.deletedBody']() : m['dayMember.cancelledBody']()}
						</p>
						<!-- Only after the person's own deletion: the clean-up also gives `deleted`, and
						     then there is no hash. The API does not tell the two apart. -->
						{#if result === 'deleted'}
							<p class="text-sm text-muted-foreground">{m['dayMember.deleteHashNote']()}</p>
						{/if}
						{#if summary}
							<dl class="space-y-1">
								<dt class="sr-only">{m['dayMember.date']()}</dt>
								<dd class="break-words font-extrabold">{summary.eventName}</dd>
								<dd class="text-sm text-muted-foreground">
									{formatEventDate(summary.eventStart, summary.eventTimezone)}
								</dd>
							</dl>
						{/if}
					{/if}
				</CardContent>
			</Card>
		{/if}
	{:else if view === 'not_found'}
		<div id={HEADING_ID} tabindex="-1">
			<EmptyState
				level={1}
				icon={MailX}
				tone="neutral"
				title={m['dayMember.invalidTitle']()}
				body={m['dayMember.invalidBody']()}
			/>
		</div>
	{:else}
		<EmptyState
			level={1}
			icon={view === 'throttled' ? Hourglass : TriangleAlert}
			tone="warning"
			title={view === 'throttled' ? m['dayMember.throttledTitle']() : m['dayMember.errorTitle']()}
			body={view === 'throttled' ? m['dayMember.throttledBody']() : m['dayMember.errorBody']()}
		>
			{#snippet action()}
				<!-- An empty href is this page with its query. Not `Button`: it takes "" as no link. -->
				<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -->
				<!-- svelte-ignore a11y_invalid_attribute -->
				<a href="" data-sveltekit-reload class={buttonVariants({ class: 'min-h-11' })}>
					{m['dayMember.retry']()}
				</a>
			{/snippet}
		</EmptyState>
	{/if}
</div>
