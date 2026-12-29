<script lang="ts">
	import { tick, untrack } from 'svelte';
	import { invalidateAll } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { Hourglass, MailX, TriangleAlert } from '@lucide/svelte';
	import type { ActionData, PageData } from './$types';
	import type { SaveState } from './+page.server';
	import type { DayMemberTicket } from '$lib/server/day-member-tickets';
	import type { DayMember, Person } from '$lib/day-member/person';
	import { Button, buttonVariants } from '$lib/components/ui/button';
	import { Card, CardContent } from '$lib/components/ui/card';
	import PageHeader from '$lib/components/common/PageHeader.svelte';
	import EmptyState from '$lib/components/common/EmptyState.svelte';
	import DayMemberEmailStatus from '$lib/components/day-member/DayMemberEmailStatus.svelte';
	import DayMemberStateBadge from '$lib/components/day-member/DayMemberStateBadge.svelte';
	import PersonChangeForm from '$lib/components/day-member/PersonChangeForm.svelte';
	import { formatDateTime } from '$lib/utils/date';
	import { TOKEN_PAGE_REFERRER_POLICY } from '$lib/utils/referrer-policy';
	import * as m from '$lib/paraglide/messages.js';

	interface Props {
		data: PageData;
		form?: ActionData;
	}
	const { data, form }: Props = $props();

	const result = $derived(data.result);
	const action = $derived(`?token=${encodeURIComponent(data.token)}`);

	/** Saved persons: the action result holds only the last one. */
	const updated = $state<Record<string, DayMember | undefined>>({});
	const open = $state<Record<string, boolean>>({});
	/** A new version remounts the form with the current values. */
	const version = $state<Record<string, number>>({});
	let dismissed = $state.raw<ActionData>(null);
	const headings: Record<string, HTMLHeadingElement> = {};

	const save = $derived<SaveState | undefined>(form && form !== dismissed ? form.save : undefined);
	const orphan = $derived(
		!!save &&
			result.status === 'ok' &&
			!result.view.tickets.some((ticket) => ticket.ticketId === save.ticketId)
	);

	function reset(ticketId: string): void {
		open[ticketId] = false;
		version[ticketId] = (version[ticketId] ?? 0) + 1;
	}

	$effect(() => {
		const saved = form?.save;
		if (saved?.outcome !== 'saved' && saved?.outcome !== 'conflict') return;
		untrack(() => {
			if (saved.outcome === 'saved' && saved.dayMember) updated[saved.ticketId] = saved.dayMember;
			else {
				// Read the tickets again: an earlier answer must not hide the new state.
				updated[saved.ticketId] = undefined;
				void invalidateAll();
			}
			reset(saved.ticketId);
			// The form closes: keep the focus on this ticket (WCAG 2.4.3).
			void tick().then(() => headings[saved.ticketId]?.focus());
		});
	});

	function cancel(ticketId: string): void {
		if (form?.save.ticketId === ticketId) dismissed = form;
		reset(ticketId);
		void tick().then(() => headings[ticketId]?.focus());
	}

	function statusText(state: SaveState | undefined): string {
		if (state?.outcome === 'saved') return m['dayMember.savedPerson']();
		if (state?.outcome === 'unchanged') return m['dayMember.unchangedPerson']();
		return '';
	}

	function failureText(state: SaveState | undefined): string {
		switch (state?.outcome) {
			case 'conflict':
				return state.detail;
			case 'not_found':
				return m['dayMember.buyerInvalidBody']();
			case 'throttled':
				return m['dayMember.throttledBody']();
			case 'error':
				return m['dayMember.errorSave']();
			default:
				return '';
		}
	}

	/** Refused values stay in an open form; after a save or a conflict the stored ones show. */
	function keepsInput(state: SaveState | undefined): state is SaveState {
		return !!state && state.outcome !== 'saved' && state.outcome !== 'conflict';
	}

	function initialValues(member: DayMember, state: SaveState | undefined): Person {
		if (keepsInput(state)) return state.values;
		return { fullName: member.fullName ?? '', email: member.email ?? '' };
	}
</script>

<svelte:head>
	<title>{m['dayMember.buyerPageTitle']()}</title>
	<!-- The link token must never be indexed or leak through Referer. -->
	<meta name="robots" content="noindex,nofollow" />
	<meta name="referrer" content={TOKEN_PAGE_REFERRER_POLICY} />
</svelte:head>

{#snippet personForm(
	ticket: DayMemberTicket,
	member: DayMember,
	state: SaveState | undefined,
	onCancel?: () => void
)}
	{#key version[ticket.ticketId]}
		<PersonChangeForm
			idPrefix="ticket-{ticket.ticketId}"
			{action}
			hidden={{ ticket_id: ticket.ticketId }}
			initial={initialValues(member, state)}
			current={member}
			changesLeft={member.changesLeft}
			serverErrors={state?.outcome === 'invalid' ? state.errors : undefined}
			{onCancel}
		/>
	{/key}
{/snippet}

{#snippet retry()}
	<!-- An empty href is this page with its query: the token is not written again. -->
	<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -->
	<!-- svelte-ignore a11y_invalid_attribute -->
	<a href="" data-sveltekit-reload class={buttonVariants({ class: 'min-h-11' })}>
		{m['dayMember.retry']()}
	</a>
{/snippet}

<div class="container mx-auto max-w-2xl px-4 py-10 sm:py-14">
	{#if result.status !== 'ok'}
		<!-- A native POST reads the tickets again; when that fails, still say what was done. -->
		{#if statusText(save)}
			<p role="status" class="mb-6 text-center font-medium">{statusText(save)}</p>
		{/if}
		{#if save?.outcome === 'conflict'}
			<p role="alert" class="mb-6 text-center text-sm text-destructive">{save.detail}</p>
		{/if}
		{#if result.status === 'not_found'}
			<EmptyState
				level={1}
				icon={MailX}
				tone="neutral"
				title={m['dayMember.invalidTitle']()}
				body={m['dayMember.buyerInvalidBody']()}
			>
				{#snippet action()}
					<Button href={resolve('/', {})} class="min-h-11">
						{m['memberInvite.goHome']()}
					</Button>
				{/snippet}
			</EmptyState>
		{:else if result.status === 'throttled'}
			<EmptyState
				level={1}
				icon={Hourglass}
				tone="warning"
				title={m['dayMember.throttledTitle']()}
				body={m['dayMember.throttledBody']()}
				action={retry}
			/>
		{:else}
			<EmptyState
				level={1}
				icon={TriangleAlert}
				tone="warning"
				title={m['dayMember.errorTitle']()}
				body={m['dayMember.errorBody']()}
				action={retry}
			/>
		{/if}
	{:else}
		{@const view = result.view}
		<PageHeader
			volume="celebration"
			kicker={m['dayMember.kicker']()}
			title={m['dayMember.buyerPageTitle']()}
			subtitle={m['dayMember.buyerPageSubtitle']({
				event: view.eventName,
				organization: view.organizationName
			})}
		/>
		<p class="mt-2 text-sm text-muted-foreground">
			{m['dayMember.date']()}:
			<time datetime={view.eventStart}>
				{formatDateTime(view.eventStart, view.eventTimezone)}
			</time>
		</p>

		{#if orphan}
			<p role="alert" class="mt-4 text-sm text-destructive">
				{save?.outcome === 'conflict' ? save.detail : m['dayMember.errorSave']()}
			</p>
		{/if}

		<ul class="mt-8 space-y-4">
			{#each view.tickets as ticket (ticket.ticketId)}
				{@const id = ticket.ticketId}
				{@const member = updated[id] ?? ticket.dayMember}
				{@const state = save?.ticketId === id ? save : undefined}
				<li data-testid="day-member-ticket">
					<Card>
						<CardContent class="space-y-4 p-5 sm:p-6">
							<div class="flex flex-wrap items-center justify-between gap-2">
								<h2
									bind:this={headings[id]}
									tabindex="-1"
									class="break-words text-lg font-extrabold"
								>
									{ticket.tierName}
								</h2>
								{#if member}
									<DayMemberStateBadge state={member.state} />
								{/if}
							</div>

							{#if member?.fullName || member?.email}
								<div class="break-words text-sm">
									{#if member.fullName}
										<p class="font-medium">
											{m['dayMember.ticketFor']({ name: member.fullName })}
										</p>
									{/if}
									{#if member.email}
										<p class="text-muted-foreground">{member.email}</p>
									{/if}
								</div>
							{/if}

							{#if member?.state === 'waiting'}
								<DayMemberEmailStatus status={member.emailStatus} />
							{/if}

							<!-- Always in the DOM, so that a screen reader announces the new text. -->
							<p role="status" class="text-sm font-medium empty:sr-only">{statusText(state)}</p>
							<p role="alert" class="text-sm text-destructive empty:sr-only">
								{failureText(state)}
							</p>

							{#if member?.state === 'needs_person'}
								<p class="rounded-md border border-highlight bg-highlight/10 p-3 text-sm">
									{m['dayMember.needsPersonBody']()}
								</p>
								{#if member.canChange}
									{@render personForm(ticket, member, state)}
								{:else if member.changesLeft === 0}
									<p class="text-sm text-muted-foreground">{m['dayMember.noChangesLeft']()}</p>
								{/if}
							{:else if member?.state === 'waiting'}
								{#if member.canChange}
									<!-- A disclosure, so that it opens without JavaScript. -->
									<details
										open={open[id] ?? keepsInput(state)}
										ontoggle={(event) => (open[id] = event.currentTarget.open)}
									>
										<summary
											class={buttonVariants({
												variant: 'outline',
												class: 'min-h-11 cursor-pointer'
											})}
										>
											{m['dayMember.changePerson']()}
										</summary>
										<div class="pt-4">
											{@render personForm(ticket, member, state, () => cancel(id))}
										</div>
									</details>
								{:else if member.changesLeft === 0}
									<p class="text-sm text-muted-foreground">{m['dayMember.noChangesLeft']()}</p>
								{/if}
							{/if}
						</CardContent>
					</Card>
				</li>
			{/each}
		</ul>
	{/if}
</div>
