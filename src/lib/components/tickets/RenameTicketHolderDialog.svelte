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
	import { Input } from '$lib/components/ui/input';
	import { Label } from '$lib/components/ui/label';
	import { Loader2 } from '@lucide/svelte';
	import { createMutation } from '@tanstack/svelte-query';
	import { toast } from 'svelte-sonner';
	import { dashboardUpdateTicketGuestName, eventadminticketsUpdateTicketGuestName } from '$lib/api';
	import { extractApiErrorDetail } from '$lib/utils/api-error-detail';

	interface Props {
		open: boolean;
		ticketId: string;
		/** Admin mode: pass the event id to use the event-admin endpoint. */
		eventId?: string | null;
		/** Current holder name to prefill ('' when the ticket is nameless). */
		currentName: string;
		/** The people other than the holder on a group ticket (`group_members`). */
		groupMembers?: ReadonlyArray<{ id: string; guest_name: string }> | null;
		/** The tier's require_guest_names flag. */
		requireName?: boolean;
		accessToken: string | null;
		onClose: () => void;
		/** Called after a successful rename — parent refreshes its data. */
		onRenamed: () => void;
	}

	const {
		open,
		ticketId,
		eventId = null,
		currentName,
		groupMembers = null,
		requireName = false,
		accessToken,
		onClose,
		onRenamed
	}: Props = $props();

	let name = $state('');
	// The person whose name changes: the holder (ticketId) or a group member.
	let personId = $state('');
	let errorMessage = $state<string | null>(null);

	// Re-seed the editable copy each time the dialog opens for a ticket.
	let wasOpen = $state(false);
	$effect(() => {
		if (open && !wasOpen) {
			personId = ticketId;
			name = currentName;
			errorMessage = null;
		}
		wasOpen = open;
	});

	const members = $derived(groupMembers ?? []);
	const hasMembers = $derived(members.length > 0);
	const targetId = $derived(personId || ticketId);
	const isMember = $derived(targetId !== ticketId);

	function onPersonChange(event: Event): void {
		const id = (event.currentTarget as HTMLSelectElement).value;
		personId = id;
		name = id === ticketId ? currentName : (members.find((x) => x.id === id)?.guest_name ?? '');
		errorMessage = null;
	}

	const renameMutation = createMutation(() => ({
		mutationFn: async (guestName: string) => {
			const headers = { Authorization: `Bearer ${accessToken}` };
			const response = eventId
				? await eventadminticketsUpdateTicketGuestName({
						path: { event_id: eventId, ticket_id: targetId },
						body: { guest_name: guestName },
						headers
					})
				: await dashboardUpdateTicketGuestName({
						path: { ticket_id: targetId },
						body: { guest_name: guestName },
						headers
					});
			if (response.error !== undefined || !response.data) {
				// 409: checked-in/cancelled; 400: clearing refused on a
				// names-required event. Errors are untyped in the generated
				// client, so branch on the HTTP status.
				const status = response.response?.status;
				const detail = extractApiErrorDetail(response.error);
				const message =
					status === 409
						? m['renameTicketDialog.errorConflict']()
						: (detail ?? m['renameTicketDialog.errorGeneric']());
				throw new Error(message);
			}
			return response.data;
		},
		onSuccess: () => {
			toast.success(m['renameTicketDialog.success']());
			onRenamed();
			onClose();
		},
		onError: (err: unknown) => {
			errorMessage = err instanceof Error ? err.message : m['renameTicketDialog.errorGeneric']();
		}
	}));

	// A group member's name is mandatory only when the tier requires guest names;
	// the holder keeps the existing rule (the backend decides).
	const nameRequired = $derived(isMember && requireName);
	const nameMissing = $derived(nameRequired && name.trim() === '');

	function submit(): void {
		if (nameMissing) return;
		// Guard the un-hydrated auth window like CancelTicketDialog's
		// `enabled: !!accessToken` — never send a literal "Bearer null".
		if (renameMutation.isPending || !accessToken) return;
		errorMessage = null;
		renameMutation.mutate(name.trim());
	}
</script>

<Dialog {open} onOpenChange={(value) => (!value ? onClose() : undefined)}>
	<DialogContent class="max-w-md">
		<DialogHeader>
			<DialogTitle>{m['renameTicketDialog.title']()}</DialogTitle>
			<DialogDescription>{m['renameTicketDialog.description']()}</DialogDescription>
		</DialogHeader>

		<form
			class="space-y-2 py-2"
			onsubmit={(e) => {
				e.preventDefault();
				submit();
			}}
		>
			{#if hasMembers}
				<Label for="rename-holder-person">{m['groupTickets.rename.personLabel']()}</Label>
				<select
					id="rename-holder-person"
					class="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
					value={targetId}
					onchange={onPersonChange}
					disabled={renameMutation.isPending}
				>
					<option value={ticketId}>
						{currentName || m['groupTickets.rename.unnamedPerson']({ number: 1 })}
					</option>
					{#each members as member, i (member.id)}
						<option value={member.id}>
							{member.guest_name || m['groupTickets.rename.unnamedPerson']({ number: i + 2 })}
						</option>
					{/each}
				</select>
			{/if}
			<Label for="rename-holder-name">{m['renameTicketDialog.nameLabel']()}</Label>
			<Input
				id="rename-holder-name"
				type="text"
				bind:value={name}
				disabled={renameMutation.isPending}
				maxlength={255}
				required={nameRequired}
				aria-invalid={nameMissing || undefined}
				aria-describedby={nameMissing ? 'rename-holder-name-required' : undefined}
			/>
			{#if nameMissing}
				<!-- Why Save is disabled: a group tier that asks for every person's name. -->
				<p id="rename-holder-name-required" class="text-xs text-destructive">
					{m['groupTickets.rename.nameRequired']()}
				</p>
			{/if}
			{#if !nameRequired}
				<p class="text-xs text-muted-foreground">{m['renameTicketDialog.clearHint']()}</p>
			{/if}
			{#if errorMessage}
				<p class="text-sm text-destructive" role="alert">{errorMessage}</p>
			{/if}
		</form>

		<DialogFooter>
			<Button variant="ghost" onclick={onClose} disabled={renameMutation.isPending}>
				{m['common.cancel']()}
			</Button>
			<Button onclick={submit} disabled={renameMutation.isPending || !accessToken || nameMissing}>
				{#if renameMutation.isPending}
					<Loader2 class="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
				{/if}
				{m['renameTicketDialog.save']()}
			</Button>
		</DialogFooter>
	</DialogContent>
</Dialog>
