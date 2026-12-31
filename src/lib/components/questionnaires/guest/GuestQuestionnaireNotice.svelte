<script lang="ts">
	import { page } from '$app/state';
	import * as m from '$lib/paraglide/messages.js';
	import { Button } from '$lib/components/ui/button';
	import EmptyState from '$lib/components/common/EmptyState.svelte';
	import { CalendarX, Lock } from '@lucide/svelte';
	import { loginHrefFor, navRegisterHref } from '$lib/utils/safe-redirect';

	interface Props {
		state: 'needs_account' | 'closed' | 'deadline';
		eventUrl: string;
	}

	const { state, eventUrl }: Props = $props();

	const text = $derived(
		{
			needs_account: {
				title: m['guestQuestionnaire.needsAccountTitle'](),
				body: m['guestQuestionnaire.needsAccountBody']()
			},
			closed: {
				title: m['guestQuestionnaire.closedTitle'](),
				body: m['guestQuestionnaire.closedBody']()
			},
			deadline: {
				title: m['guestQuestionnaire.deadlineTitle'](),
				body: m['guestQuestionnaire.deadlineBody']()
			}
		}[state]
	);
</script>

<EmptyState
	level={2}
	tone={state === 'needs_account' ? 'info' : 'warning'}
	icon={state === 'needs_account' ? Lock : CalendarX}
	title={text.title}
	body={text.body}
>
	{#snippet action()}
		<div class="flex w-full flex-col gap-3 sm:w-auto sm:flex-row">
			<!-- eslint-disable svelte/no-navigation-without-resolve -- the hrefs wrap resolve() -->
			{#if state === 'needs_account'}
				<Button size="lg" class="w-full sm:w-auto" href={loginHrefFor(page.url)}>
					{m['guestQuestionnaire.logIn']()}
				</Button>
				<Button
					size="lg"
					variant="outline"
					class="w-full sm:w-auto"
					href={navRegisterHref(page.url)}
				>
					{m['login.createAccount']()}
				</Button>
			{/if}
			<Button
				size="lg"
				variant={state === 'needs_account' ? 'ghost' : 'default'}
				class="w-full sm:w-auto"
				href={eventUrl}
			>
				{m['guestQuestionnaire.backToEvent']()}
			</Button>
		</div>
		{#if state !== 'needs_account'}
			<!-- An account can still have access, for example with a personal invitation. -->
			<p class="mt-4 text-sm">
				{m['guestQuestionnaire.haveAccount']()}
				<a
					href={loginHrefFor(page.url)}
					class="inline-flex min-h-11 items-center font-bold text-primary underline"
				>
					{m['guestQuestionnaire.logIn']()}
				</a>
			</p>
		{/if}
		<!-- eslint-enable svelte/no-navigation-without-resolve -->
	{/snippet}
</EmptyState>
