<script lang="ts">
	import { onDestroy, tick } from 'svelte';
	import { useQueryClient } from '@tanstack/svelte-query';
	import { dashboardSetTicketDayMember } from '$lib/api/generated/sdk.gen';
	import type { BuyerDayMemberSchema } from '$lib/api/generated/types.gen';
	import { Button } from '$lib/components/ui/button';
	import { authStore } from '$lib/stores/auth.svelte';
	import { apiPersonErrors, type Person, type PersonErrors } from '$lib/day-member/person';
	import { toDayMember, validationErrors } from '$lib/day-member/wire';
	import DayMemberEmailStatus from './DayMemberEmailStatus.svelte';
	import DayMemberStateBadge from './DayMemberStateBadge.svelte';
	import PersonChangeForm from './PersonChangeForm.svelte';
	import * as m from '$lib/paraglide/messages.js';

	/**
	 * The person of one ticket, and the buyer's way to change them. The panel
	 * holds state for one ticket: wrap it in `{#key ticket.id}`.
	 */
	interface Props {
		ticket: { id?: string | null; day_member?: BuyerDayMemberSchema | null };
		/** The server's ticket changed: the parent reads it again. */
		onChanged?: () => void;
	}
	const { ticket, onChanged }: Props = $props();

	const uid = $props.id();
	const queryClient = useQueryClient();

	/** The answer of a save, shown until the parent hands in newer data. */
	let answer = $state.raw<{ source: unknown; dayMember: BuyerDayMemberSchema } | null>(null);
	const member = $derived(
		toDayMember(
			answer && answer.source === ticket.day_member ? answer.dayMember : ticket.day_member
		)
	);

	let formOpen = $state(false);
	let serverErrors = $state.raw<PersonErrors | undefined>(undefined);
	let saved = $state(false);
	let failure = $state('');
	let toggle = $state<HTMLElement | null>(null);
	let summary = $state<HTMLElement | null>(null);

	let destroyed = false;
	onDestroy(() => (destroyed = true));

	const editable = $derived(
		!!member?.canChange && (member.state === 'waiting' || member.state === 'needs_person')
	);

	/** After the form closes, its buttons are gone: keep the focus here (WCAG 2.4.3). */
	async function focusBack(): Promise<void> {
		await tick();
		(toggle ?? summary)?.focus();
	}

	function openForm(): void {
		serverErrors = undefined;
		saved = false;
		failure = '';
		formOpen = true;
	}

	function closeForm(): void {
		formOpen = false;
		void focusBack();
	}

	async function save(person: Person): Promise<void> {
		const ticketId = ticket.id;
		const source = ticket.day_member;
		const userId = authStore.user?.id;
		const token = authStore.accessToken;
		// Read before the request: the panel can be gone when the answer arrives.
		const notify = onChanged;
		if (!ticketId || !token) throw new Error('not signed in');

		serverErrors = undefined;
		saved = false;
		failure = '';

		const res = await dashboardSetTicketDayMember({
			path: { ticket_id: ticketId },
			body: { full_name: person.fullName, email: person.email },
			headers: { Authorization: `Bearer ${token}` }
		});

		// Another account is signed in now: the answer is not theirs.
		if (!authStore.accessToken || authStore.user?.id !== userId) return;

		const status = res.response?.status;
		const refresh = (): void => {
			void queryClient.invalidateQueries({ queryKey: ['dashboard-tickets'] });
			void queryClient.invalidateQueries({ queryKey: ['event-status'] });
			notify?.();
		};
		// 404 and 409: the ticket is not as we show it, so read it again.
		if (res.data || status === 404 || status === 409) refresh();
		if (destroyed || ticket.id !== ticketId) return;

		if (res.data) {
			if (res.data.day_member) answer = { source, dayMember: res.data.day_member };
			saved = true;
			formOpen = false;
			await focusBack();
			return;
		}

		const body = res.error as { code?: unknown; detail?: unknown } | undefined;
		const fieldErrors = apiPersonErrors(body?.code);
		if (fieldErrors) serverErrors = fieldErrors;
		else if (status === 422) serverErrors = validationErrors(body);
		else if (status === 429) failure = m['memberInvite.throttledBody']();
		else if (status === 404) failure = m['downloadPdf.notFound']();
		else if (status === 409 && typeof body?.detail === 'string') {
			failure = body.detail;
			formOpen = false;
			await focusBack();
		} else serverErrors = { form: 'save_failed' };
	}
</script>

{#if member}
	<div
		class="space-y-3 rounded-lg border border-border bg-muted/30 p-4 text-sm"
		data-testid="ticket-person-panel"
	>
		<DayMemberStateBadge state={member.state} />

		<div bind:this={summary} tabindex="-1" class="break-words">
			{#if member.fullName}
				<p class="font-medium">{m['dayMember.ticketFor']({ name: member.fullName })}</p>
			{/if}
			{#if member.email}
				<p class="text-muted-foreground">{member.email}</p>
			{/if}
		</div>

		{#if member.state === 'waiting'}
			<DayMemberEmailStatus status={member.emailStatus} />
		{/if}

		<!-- Always in the DOM, so that a screen reader announces the new text. -->
		<p role="status" class="font-medium empty:sr-only">
			{saved ? m['dayMember.savedPerson']() : ''}
		</p>
		<p role="alert" class="text-destructive empty:sr-only">{failure}</p>

		{#if member.state === 'needs_person'}
			<p class="rounded-md border border-highlight bg-highlight/10 p-3">
				{m['dayMember.needsPersonBody']()}
			</p>
		{/if}

		{#if editable && formOpen}
			<PersonChangeForm
				idPrefix="person-{uid}"
				initial={{ fullName: member.fullName ?? '', email: member.email ?? '' }}
				current={member}
				changesLeft={member.changesLeft}
				{serverErrors}
				onSave={save}
				onCancel={closeForm}
			/>
		{:else if editable}
			<Button bind:ref={toggle} type="button" variant="outline" class="min-h-11" onclick={openForm}>
				{member.state === 'needs_person'
					? m['dayMember.enterPerson']()
					: m['dayMember.changePerson']()}
			</Button>
		{:else if !member.canChange && member.changesLeft === 0 && (member.state === 'waiting' || member.state === 'needs_person')}
			<p class="text-muted-foreground">{m['dayMember.noChangesLeft']()}</p>
		{/if}
	</div>
{/if}
