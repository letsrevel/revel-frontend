<script lang="ts">
	/**
	 * The other people of one cart group (#1611): "This ticket is for me", then one
	 * set of fields for each ticket that needs a person. A tier without
	 * `day_members_allowed` shows only the children.
	 */
	import type { Snippet } from 'svelte';
	import InfoTip from '$lib/components/common/InfoTip.svelte';
	import { Button } from '$lib/components/ui/button';
	import PersonFields from '$lib/components/day-member/PersonFields.svelte';
	import { personErrorText, type Person } from '$lib/day-member/person';
	import type { VenueChartSchema } from '$lib/api/generated/types.gen';
	import * as m from '$lib/paraglide/messages.js';
	import { isLockedPosition, personAt, personPositions } from './cart-persons';
	import type { CartGroup, EventCart } from './cart.svelte';
	import type { SheetPersons } from './sheet-persons.svelte';

	interface Props {
		/** The cart group as it is shown and sent (locked values applied). */
		view: CartGroup;
		cart: EventCart;
		persons: SheetPersons;
		/** For the seat of each ticket. */
		chart: VenueChartSchema | null;
		isProcessing: boolean;
		/**
		 * The person sees the guest's stored name, else their email address. A returning
		 * guest keeps the stored name, whatever they type now, so the note is for every guest.
		 */
		isGuest: boolean;
		/** The holder name of the buyer's own ticket. */
		children?: Snippet;
	}
	const { view, cart, persons, chart, isProcessing, isGuest, children }: Props = $props();

	const tierId = $derived(view.tier.id);
	const positions = $derived(personPositions(view));
	const held = $derived(persons.locked?.[tierId]);
	const refused = $derived(persons.ownTicketHeld === tierId);
	const ownHint = $derived(
		refused
			? m['dayMember.errorOwnTicketHeld']()
			: !view.ownTicket && cart.holdsOwnTicket(tierId)
				? m['dayMember.ownTicketHeldHint']()
				: null
	);
	const hintId = $derived(`cart-person-${tierId}-own-hint`);
	const lockedId = $derived(`cart-person-${tierId}-locked`);
	const describedBy = $derived(
		[ownHint ? hintId : null, held ? lockedId : null].filter(Boolean).join(' ') || undefined
	);

	/** Seats stay with their ticket position: show which person gets which seat. */
	function seatAt(position: number): string | null {
		const seatId = view.seatIds[position];
		if (!seatId) return null;
		const seats = chart?.sectors?.flatMap((sector) => sector.seats ?? []) ?? [];
		const label = seats.find((seat) => seat.id === seatId)?.label;
		return label ? m['myTicket.seatLabel']({ number: label }) : null;
	}

	function update(position: number, person: Person): void {
		const before = personAt(view.persons, position);
		cart.setPerson(tierId, position, person);
		persons.unmark(
			tierId,
			position,
			(['fullName', 'email'] as const).filter((key) => before[key] !== person[key])
		);
	}
</script>

{#if view.tier.day_members_allowed}
	<div>
		<label class="flex min-h-11 cursor-pointer items-center gap-3 text-sm font-medium">
			<input
				type="checkbox"
				class="size-6 shrink-0 cursor-pointer accent-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:cursor-not-allowed"
				checked={view.ownTicket}
				disabled={isProcessing || !!held}
				aria-describedby={describedBy}
				data-person-focus={refused ? '' : undefined}
				onchange={(event) => cart.setOwnTicket(tierId, event.currentTarget.checked)}
			/>
			{m['dayMember.ownTicket']()}
		</label>
		{#if ownHint}
			<p
				id={hintId}
				role={refused ? 'alert' : undefined}
				class="text-sm {refused ? 'text-destructive' : 'text-muted-foreground'}"
			>
				{ownHint}
			</p>
		{/if}
		{#if view.ownTicket && seatAt(0)}
			<p class="text-xs text-muted-foreground">{seatAt(0)}</p>
		{/if}
		{#if held}
			<p id={lockedId} class="text-sm text-muted-foreground">
				{m['dayMember.lockedPersons']()}
			</p>
		{/if}
	</div>
{/if}

{@render children?.()}

{#if positions.length > 0}
	<div class="flex items-start gap-1 text-sm text-muted-foreground">
		<p>{m['dayMember.personDataHint']()}</p>
		{#if isGuest}
			<InfoTip
				label={m['dayMember.guestEmailShownLabel']()}
				text={m['dayMember.guestEmailShown']()}
				class="-mt-1.5"
			/>
		{/if}
	</div>
	{#each positions as position (position)}
		{@const errors = persons.errorsAt(tierId, position)}
		{@const seat = seatAt(position)}
		<fieldset class="min-w-0 space-y-3">
			<legend class="mb-2 text-sm font-bold">
				{m['dayMember.personNumber']({ number: position + 1 })}{#if seat}
					<span class="font-normal text-muted-foreground"> · {seat}</span>
				{/if}
			</legend>
			<PersonFields
				idPrefix="cart-person-{tierId}-{position}"
				person={personAt(view.persons, position)}
				onChange={(person) => update(position, person)}
				{errors}
				disabled={isProcessing || isLockedPosition(held, position)}
			/>
			{#if errors.email === 'duplicate_held'}
				<Button
					variant="outline"
					class="min-h-11"
					disabled={isProcessing}
					onclick={() => persons.showTickets()}
				>
					{m['dayMember.showMyTickets']()}
				</Button>
			{/if}
			{#if errors.form}
				<!-- About the whole person, so no field takes the focus: the text does. -->
				<p role="alert" tabindex="-1" data-person-focus class="text-sm text-destructive">
					{personErrorText(errors.form)}
				</p>
			{/if}
		</fieldset>
	{/each}
{/if}
