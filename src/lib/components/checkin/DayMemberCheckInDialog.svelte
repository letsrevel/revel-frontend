<script lang="ts">
	import * as m from '$lib/paraglide/messages.js';
	import {
		Dialog,
		DialogContent,
		DialogDescription,
		DialogFooter,
		DialogHeader,
		DialogTitle
	} from '$lib/components/ui/dialog';
	import { Button } from '$lib/components/ui/button';
	import MarkdownContent from '$lib/components/common/MarkdownContent.svelte';
	import ComplianceCallout from '$lib/components/compliance/ComplianceCallout.svelte';
	import {
		dayMemberRefusalTitle,
		type DayMemberCheckInError
	} from '$lib/components/tickets/door-day-member';
	import type { CheckInQuestion } from '$lib/components/tickets/checkin-question.svelte';
	import DoorPersonWarnings from './DoorPersonWarnings.svelte';

	/**
	 * The question about the person of a day membership ticket that somebody else
	 * bought. Nothing was checked in yet: staff confirm who it is and tell the person
	 * what the check-in means, or let the guest in without a membership.
	 */
	interface Props {
		question: CheckInQuestion<DayMemberCheckInError> | null;
		pending?: boolean;
		/** Why the last answer failed. */
		errorMessage?: string | null;
		organizationName?: string | null;
		onConfirmPerson: () => void;
		onWithoutMembership: () => void;
		onCancel: () => void;
	}

	const {
		question,
		pending = false,
		errorMessage = null,
		organizationName,
		onConfirmPerson,
		onWithoutMembership,
		onCancel
	}: Props = $props();

	// Keep the last question so the content does not collapse during the exit animation.
	let lastQuestion = $state.raw<CheckInQuestion<DayMemberCheckInError> | null>(null);
	$effect(() => {
		if (question) lastQuestion = question;
	});
	const shown = $derived(question ?? lastQuestion);
	const error = $derived(shown?.error);
	const person = $derived(shown?.attempt.preview?.person ?? error?.person);
	// No person at all = a card or pass scan, with no ticket to read: staff must still
	// say what the check-in means. A person without the flag = unknown ban standing.
	const mayNotJoin = $derived(!!person && person.banned !== false);
	const organization = $derived(error?.organizationName ?? organizationName ?? '');

	let cancelEl = $state<HTMLButtonElement | null>(null);

	// Each new question and each failed answer puts the focus on the safe choice. The
	// buttons are disabled while the request runs, so wait until they are enabled.
	$effect(() => {
		if (question && !pending) cancelEl?.focus();
	});
</script>

<Dialog open={!!question} onOpenChange={(value) => !value && !pending && onCancel()}>
	<DialogContent
		class="max-h-[90vh] overflow-y-auto sm:max-w-md"
		showCloseButton={!pending}
		escapeKeydownBehavior={pending ? 'ignore' : 'close'}
		interactOutsideBehavior={pending ? 'ignore' : 'close'}
		onOpenAutoFocus={(event) => {
			event.preventDefault();
			cancelEl?.focus();
		}}
	>
		{#if error}
			{@const confirms = error.code === 'day_member_confirm_person'}
			<DialogHeader>
				<DialogTitle class="break-words pr-6">{dayMemberRefusalTitle(error)}</DialogTitle>
				<DialogDescription class="text-foreground">
					{#if error.code === 'day_member_confirm_person'}
						<!-- A banned person does not become a member, so the sentence would be wrong. -->
						{mayNotJoin
							? m['checkInWindow.description']()
							: m['dayMember.doorConfirmTell']({ organization })}
					{:else if error.code === 'day_member_missing'}
						{m['dayMember.doorMissingBody']()}
					{:else}
						{m['dayMember.doorNotInformedBody']()}
					{/if}
				</DialogDescription>
			</DialogHeader>

			{#if !confirms && person?.full_name}
				<p class="text-sm font-medium">
					{m['dayMember.ticketFor']({ name: person.full_name })}
				</p>
			{/if}

			<DoorPersonWarnings {person} organizationName={organization} />

			{#if confirms && error.texts.length > 0}
				{#key error}
					<details class="rounded-md border">
						<summary
							class="flex min-h-11 cursor-pointer items-center rounded-md px-3 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
						>
							{m['dayMember.doorShowTexts']()}
						</summary>
						<div class="space-y-3 border-t p-3">
							{#each error.texts as text, index (index)}
								<MarkdownContent content={text} linksInNewTab />
							{/each}
						</div>
					</details>
				{/key}
			{/if}

			{#if errorMessage}
				<ComplianceCallout tone="blocked" role="alert">
					<p>{errorMessage}</p>
				</ComplianceCallout>
			{/if}

			{#if !confirms}
				<p id="door-without-membership-note" class="text-sm text-muted-foreground">
					{m['dayMember.doorWithoutMembershipNote']()}
				</p>
			{/if}

			<DialogFooter class="gap-2">
				<Button
					variant={confirms ? 'outline' : 'default'}
					class="h-auto min-h-11 whitespace-normal"
					bind:ref={cancelEl}
					onclick={onCancel}
					disabled={pending}
				>
					{m['dayMember.doorCancel']()}
				</Button>
				{#if confirms}
					<Button
						class="h-auto min-h-11 whitespace-normal"
						onclick={onConfirmPerson}
						disabled={pending}
					>
						{pending ? m['dayMember.doorCheckingIn']() : m['dayMember.doorConfirmButton']()}
					</Button>
				{:else}
					<Button
						variant="outline"
						class="h-auto min-h-11 whitespace-normal"
						aria-describedby="door-without-membership-note"
						onclick={onWithoutMembership}
						disabled={pending}
					>
						{pending ? m['dayMember.doorCheckingIn']() : m['dayMember.doorWithoutMembership']()}
					</Button>
				{/if}
			</DialogFooter>
		{/if}
	</DialogContent>
</Dialog>
