<script lang="ts">
	import { tick } from 'svelte';
	import { page as appPage } from '$app/state';
	import { Hourglass, MailX, TriangleAlert } from '@lucide/svelte';
	import type { ActionData, PageData } from './$types';
	import { buttonVariants } from '$lib/components/ui/button';
	import { Card, CardContent } from '$lib/components/ui/card';
	import EmptyState from '$lib/components/common/EmptyState.svelte';
	import PageHeader from '$lib/components/common/PageHeader.svelte';
	import DeleteAnswers from '$lib/components/events/guest-answers/DeleteAnswers.svelte';
	import { withSiteName } from '$lib/seo/tenant';
	import { TOKEN_PAGE_REFERRER_POLICY } from '$lib/utils/referrer-policy';
	import * as m from '$lib/paraglide/messages.js';

	interface Props {
		data: PageData;
		form?: ActionData;
	}
	const { data, form }: Props = $props();

	const HEADING_ID = 'delete-answers-result';

	const answers = $derived(data.answers);
	const result = $derived(form?.result);

	/** The answer of the DELETE wins over what `load` read before or after it. */
	const view = $derived(result === 'deleted' || result === 'not_found' ? result : answers.state);
	const failure = $derived(result === 'throttled' || result === 'error' ? result : null);

	// The delete button is gone after the answer, so focus moves to the result.
	$effect(() => {
		if (result && !failure) {
			void tick().then(() => document.getElementById(HEADING_ID)?.focus());
		}
	});
</script>

<svelte:head>
	<title
		>{withSiteName(m['guestQuestionnaire.deletePageTitle'](), appPage.data.tenant, ' - ')}</title
	>
	<!-- The token is in the URL: never index it, never send it as Referer. -->
	<meta name="robots" content="noindex,nofollow" />
	<meta name="referrer" content={TOKEN_PAGE_REFERRER_POLICY} />
</svelte:head>

<div class="container mx-auto max-w-2xl space-y-8 px-4 py-10 sm:py-14">
	{#if (view === 'pending' || view === 'submitted') && (answers.state === 'pending' || answers.state === 'submitted')}
		<PageHeader volume="celebration" title={m['guestQuestionnaire.deletePageTitle']()} />
		<Card>
			<CardContent class="space-y-4 break-words p-6 sm:p-8">
				{@const names = { organization: answers.organizationName, event: answers.eventName }}
				<p>
					{answers.state === 'submitted'
						? m['guestQuestionnaire.deleteIntroSubmitted'](names)
						: m['guestQuestionnaire.deleteIntroPending'](names)}
				</p>
				<p>{m['guestQuestionnaire.deleteList']()}</p>
				<ul class="list-disc space-y-1 pl-5 font-bold">
					{#each answers.questionnaires as name, index (index)}
						<li>{name}</li>
					{/each}
				</ul>
				{#if answers.state === 'pending'}
					<p>{m['guestQuestionnaire.deletePending']()}</p>
				{:else}
					<p>{m['guestQuestionnaire.deleteTicketsStay']()}</p>
					<!-- Both can be true: one questionnaire approved, another one not accepted. -->
					<p>{m['guestQuestionnaire.deleteApproval']()}</p>
					{#if answers.endsApprovalEverywhere}
						<p>{m['guestQuestionnaire.deleteApprovalEverywhere']()}</p>
					{/if}
					{#if answers.keepsVerdict}
						<p>{m['guestQuestionnaire.deleteKeepsVerdict']()}</p>
					{/if}
				{/if}
			</CardContent>
		</Card>
		<DeleteAnswers token={data.token} {failure} />
	{:else if view === 'deleted'}
		<PageHeader
			volume="celebration"
			title={m['guestQuestionnaire.deletedTitle']()}
			titleAttrs={{ id: HEADING_ID, tabindex: -1 }}
		/>
		<Card>
			<CardContent class="p-6 sm:p-8">
				<p>{m['guestQuestionnaire.deletedBody']()}</p>
			</CardContent>
		</Card>
	{:else if view === 'not_found'}
		<div id={HEADING_ID} tabindex="-1">
			<EmptyState
				level={1}
				icon={MailX}
				tone="neutral"
				title={m['guestQuestionnaire.deletePageTitle']()}
				body={m['guestQuestionnaire.invalidLink']()}
			/>
		</div>
	{:else}
		<EmptyState
			level={1}
			icon={view === 'throttled' ? Hourglass : TriangleAlert}
			tone="warning"
			title={view === 'throttled'
				? m['guestQuestionnaire.throttledTitle']()
				: m['guestQuestionnaire.loadErrorTitle']()}
			body={view === 'throttled'
				? m['guestQuestionnaire.tooManyRequests']()
				: m['guestQuestionnaire.loadErrorBody']()}
		>
			{#snippet action()}
				<!-- An empty href is this page with its query. Not `Button`: it takes "" as no link. -->
				<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -->
				<!-- svelte-ignore a11y_invalid_attribute -->
				<a href="" data-sveltekit-reload class={buttonVariants({ class: 'min-h-11' })}>
					{m['guestQuestionnaire.retry']()}
				</a>
			{/snippet}
		</EmptyState>
	{/if}
</div>
