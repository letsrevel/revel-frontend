<script lang="ts">
	import { tick } from 'svelte';
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import { page as appPage } from '$app/state';
	import { Loader2 } from '@lucide/svelte';
	import type { ActionData, PageData } from './$types';
	import type { EventTarget } from '$lib/server/guest-questionnaire-links';
	import { Button } from '$lib/components/ui/button';
	import { Card, CardContent } from '$lib/components/ui/card';
	import PageHeader from '$lib/components/common/PageHeader.svelte';
	import { withSiteName } from '$lib/seo/tenant';
	import { TOKEN_PAGE_REFERRER_POLICY } from '$lib/utils/referrer-policy';
	import { loginHref } from '$lib/utils/safe-redirect';
	import * as m from '$lib/paraglide/messages.js';

	interface Props {
		data: PageData;
		form?: ActionData;
	}
	const { data, form }: Props = $props();

	const HEADING_ID = 'confirm-questionnaire-result';

	let isSubmitting = $state(false);
	/** The POST did not reach our own server. */
	let unreachable = $state(false);

	const result = $derived(form?.result ?? null);
	const failure = $derived.by(() => {
		if (unreachable) return 'error';
		return result?.state === 'throttled' || result?.state === 'error' ? result.state : null;
	});
	const canSend = $derived(
		data.token !== '' &&
			(result === null || result.state === 'throttled' || result.state === 'error')
	);
	const invalid = $derived(data.token === '' || result?.state === 'invalid');
	const context = $derived(result && 'event' in result ? result : null);
	const kicker = $derived(result && 'eventName' in result ? result.eventName : null);

	/** With the invitation, because the email often opens on a device that does not have it. */
	function eventHref(event: EventTarget): string {
		const path = resolve('/(public)/events/[org_slug]/[event_slug]', {
			org_slug: event.organizationSlug,
			event_slug: event.eventSlug
		});
		return event.eventToken ? `${path}?et=${encodeURIComponent(event.eventToken)}` : path;
	}

	const title = $derived.by(() => {
		switch (result?.state) {
			case 'confirmed':
				return m['guestQuestionnaire.confirmedTitle']();
			case 'expired':
				return m['guestQuestionnaire.expiredTitle']();
			case 'closed':
				return m['guestQuestionnaire.closedTitle']();
			case 'deadline':
				return m['guestQuestionnaire.deadlineTitle']();
			case 'refused':
				return result.questionnaireName
					? m['guestQuestionnaire.refusedTitle']({ questionnaire: result.questionnaireName })
					: m['guestQuestionnaire.confirmFailedTitle']();
			case 'account_exists':
				return m['guestQuestionnaire.confirmFailedTitle']();
			default:
				return m['guestQuestionnaire.confirmPageTitle']();
		}
	});

	// The button is gone after a final answer, so focus moves to the heading.
	$effect(() => {
		if (result && !canSend) {
			void tick().then(() => document.getElementById(HEADING_ID)?.focus());
		}
	});
</script>

<svelte:head>
	<title
		>{withSiteName(m['guestQuestionnaire.confirmPageTitle'](), appPage.data.tenant, ' - ')}</title
	>
	<!-- The token is in the URL: never index it, never send it as Referer. -->
	<meta name="robots" content="noindex,nofollow" />
	<meta name="referrer" content={TOKEN_PAGE_REFERRER_POLICY} />
</svelte:head>

<div class="container mx-auto max-w-2xl space-y-8 px-4 py-10 sm:py-14">
	<PageHeader
		volume="celebration"
		class="break-words"
		kicker={kicker ?? undefined}
		{title}
		titleAttrs={{ id: HEADING_ID, tabindex: -1 }}
	/>

	<Card>
		<CardContent class="space-y-4 break-words p-6 sm:p-8">
			{#if canSend}
				<p>{m['guestQuestionnaire.confirmPrompt']()}</p>
				<!-- Gone while the request runs, so that the same failure is announced again. -->
				{#if failure && !isSubmitting}
					<p role="alert" class="rounded-lg border border-destructive p-4 text-sm">
						{failure === 'throttled'
							? m['guestQuestionnaire.tooManyRequests']()
							: m['guestQuestionnaire.sendFailed']()}
					</p>
				{/if}
				<!-- The action keeps ?token=, so the POST works without JavaScript. -->
				<form
					method="POST"
					action="?token={encodeURIComponent(data.token)}"
					use:enhance={({ cancel }) => {
						if (isSubmitting) return cancel();
						isSubmitting = true;
						unreachable = false;
						return async ({ result: answer, update }) => {
							try {
								// An `error` result would replace the page, and the button with it.
								if (answer.type === 'error') unreachable = true;
								else await update({ reset: false, invalidateAll: false });
							} finally {
								isSubmitting = false;
							}
						};
					}}
				>
					<!-- aria-disabled, not disabled: focus stays on the button. -->
					<Button
						type="submit"
						aria-disabled={isSubmitting}
						class="min-h-11 w-full gap-2 aria-disabled:opacity-60 sm:w-auto"
					>
						{#if isSubmitting}
							<Loader2 class="h-4 w-4 animate-spin" aria-hidden="true" />
							{m['guestQuestionnaire.confirming']()}
						{:else}
							{m['guestQuestionnaire.send']()}
						{/if}
					</Button>
				</form>
			{:else if invalid}
				<p>{m['guestQuestionnaire.invalidLink']()}</p>
				<Button href={resolve('/', {})} variant="outline" class="min-h-11">
					{m['guest_attendance.common_goToHomepage']()}
				</Button>
			{:else if result?.state === 'confirmed'}
				<p>
					{#if result.needsReview}
						{m['guestQuestionnaire.confirmedReview']({ event: result.eventName })}
					{:else if result.requiresTicket}
						{m['guestQuestionnaire.confirmedTicket']({ event: result.eventName })}
					{:else}
						{m['guestQuestionnaire.confirmedRsvp']({ event: result.eventName })}
					{/if}
				</p>
				<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- eventHref resolves -->
				<Button href={eventHref(result)} class="min-h-11">
					{#if result.needsReview}
						{m['guestQuestionnaire.backToEvent']()}
					{:else if result.requiresTicket}
						{m['guestQuestionnaire.confirmedCtaTicket']()}
					{:else}
						{m['guestQuestionnaire.confirmedCtaRsvp']()}
					{/if}
				</Button>
			{:else if result?.state === 'account_exists'}
				<p>{result.detail}</p>
				<!-- No returnUrl: this page holds the token. -->
				<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- loginHref resolves -->
				<Button href={loginHref()} class="min-h-11">{m['guestQuestionnaire.logIn']()}</Button>
			{:else if context}
				{#if context.state === 'expired'}
					<p>{m['guestQuestionnaire.expiredBody']()}</p>
				{:else if context.state === 'closed'}
					<p>{m['guestQuestionnaire.closedBody']()}</p>
				{:else if context.state === 'deadline'}
					<p>{m['guestQuestionnaire.deadlineBody']()}</p>
				{:else if context.state === 'refused'}
					<p>{context.detail}</p>
				{/if}
				{#if context.event}
					<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- eventHref resolves -->
					<Button href={eventHref(context.event)} class="min-h-11">
						{m['guestQuestionnaire.answerAgain']()}
					</Button>
				{:else}
					<Button href={resolve('/', {})} variant="outline" class="min-h-11">
						{m['guest_attendance.common_goToHomepage']()}
					</Button>
				{/if}
			{/if}
		</CardContent>
	</Card>
</div>
