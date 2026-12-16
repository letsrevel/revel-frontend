<script lang="ts">
	import * as m from '$lib/paraglide/messages.js';
	import { Input } from '$lib/components/ui/input';
	import { Label } from '$lib/components/ui/label';
	import { Users } from '@lucide/svelte';
	import type { SeatAssignmentMode } from '$lib/api/generated/types.gen';
	import { extractFieldErrors } from '$lib/utils/errors';
	import { numericField } from '$lib/utils/numeric-input.svelte';

	interface Props {
		/** People admitted by one ticket (1 = a normal ticket). */
		peoplePerTicket: number;
		requireGuestNames: boolean;
		/** Raw total-quantity input of the availability section ('' = unlimited). */
		totalQuantity: string;
		seatAssignmentMode: SeatAssignmentMode;
		/** A membership grant is set on the tier. */
		grantsMembership: boolean;
		/** Tickets already sold (edit mode); the group size is frozen once above 0. */
		quantitySold?: number;
		/** The last save error; field errors for the group size and quantity show here. */
		saveError?: unknown;
		isPending: boolean;
	}

	let {
		peoplePerTicket = $bindable(),
		requireGuestNames = $bindable(),
		totalQuantity,
		seatAssignmentMode,
		grantsMembership,
		quantitySold = 0,
		saveError = null,
		isPending
	}: Props = $props();

	const sizeField = numericField({
		value: () => peoplePerTicket,
		commit: (next: number) => (peoplePerTicket = next),
		min: 1,
		max: 20
	});

	// First matching reason wins; it is also what the hint under the input says.
	// Seating and grant only block going from 1 to a group: above 1 the size stays
	// editable (so the organizer can step back down) and the hint is a warning.
	const lockReason = $derived(
		quantitySold > 0
			? m['groupTickets.tierForm.lockedSold']()
			: seatAssignmentMode !== 'none'
				? m['groupTickets.tierForm.lockedSeating']()
				: grantsMembership
					? m['groupTickets.tierForm.lockedGrant']()
					: ''
	);
	const locked = $derived(quantitySold > 0 || (peoplePerTicket <= 1 && lockReason !== ''));

	const fieldErrors = $derived(extractFieldErrors(saveError));
	const sizeError = $derived(
		fieldErrors.find((e) => e.field === 'people_per_ticket')?.messages.join(' ') ?? ''
	);
	const quantityError = $derived(
		fieldErrors.find((e) => e.field === 'total_quantity')?.messages.join(' ') ?? ''
	);

	const parsedQuantity = $derived(parseInt(String(totalQuantity ?? '')));
	const showPlaces = $derived(peoplePerTicket > 1 && Number.isFinite(parsedQuantity));
	const describedBy = $derived(
		[
			'tier-people-per-ticket-help',
			lockReason ? 'tier-people-per-ticket-lock' : '',
			showPlaces ? 'tier-people-per-ticket-places' : '',
			sizeError ? 'tier-people-per-ticket-error' : ''
		]
			.filter(Boolean)
			.join(' ')
	);
</script>

<fieldset class="space-y-3 rounded-lg border border-border bg-muted/30 p-4">
	<legend class="sr-only">{m['groupTickets.tierForm.sectionTitle']()}</legend>
	<div class="flex items-center gap-2 text-sm font-medium" aria-hidden="true">
		<Users class="h-4 w-4 text-primary" />
		{m['groupTickets.tierForm.sectionTitle']()}
	</div>

	<div>
		<Label for="tier-people-per-ticket">{m['groupTickets.tierForm.peoplePerTicket']()}</Label>
		<Input
			id="tier-people-per-ticket"
			type="number"
			inputmode="numeric"
			min={1}
			max={20}
			step={1}
			class="sm:w-32"
			value={sizeField.value}
			oninput={sizeField.oninput}
			onblur={sizeField.onblur}
			disabled={isPending || locked}
			aria-invalid={sizeError ? 'true' : undefined}
			aria-describedby={describedBy}
		/>
		<p id="tier-people-per-ticket-help" class="mt-1 text-xs text-muted-foreground">
			{m['groupTickets.tierForm.peoplePerTicketHelp']()}
		</p>
		{#if lockReason}
			<p id="tier-people-per-ticket-lock" class="mt-1 text-xs font-medium text-foreground">
				{lockReason}
			</p>
		{/if}
		{#if showPlaces}
			<p id="tier-people-per-ticket-places" class="mt-1 text-xs text-muted-foreground">
				{m['groupTickets.tierForm.quantityPlaces']({
					size: peoplePerTicket,
					groups: Math.floor(parsedQuantity / peoplePerTicket)
				})}
			</p>
		{/if}
		{#if sizeError}
			<p id="tier-people-per-ticket-error" class="mt-1 text-sm text-destructive" role="alert">
				{sizeError}
			</p>
		{/if}
		{#if quantityError}
			<!-- TierFormAvailabilitySection's total-quantity input points here (aria-describedby). -->
			<p id="total-quantity-error" class="mt-1 text-sm text-destructive" role="alert">
				{quantityError}
			</p>
		{/if}
	</div>

	{#if peoplePerTicket > 1}
		<label class="flex cursor-pointer items-start gap-2">
			<input
				type="checkbox"
				bind:checked={requireGuestNames}
				disabled={isPending}
				class="mt-0.5 h-4 w-4 rounded border-input text-primary focus:ring-2 focus:ring-primary"
			/>
			<div>
				<span class="text-sm font-medium">{m['groupTickets.tierForm.requireGuestNames']()}</span>
				<p class="text-xs text-muted-foreground">
					{m['groupTickets.tierForm.requireGuestNamesHelp']()}
				</p>
			</div>
		</label>
		<p id="tier-group-gates-note" class="text-xs text-muted-foreground">
			{m['groupTickets.tierForm.companionsSkipGates']()}
		</p>
	{/if}

	<p class="text-xs text-muted-foreground">{m['groupTickets.tierForm.rules']()}</p>
</fieldset>
