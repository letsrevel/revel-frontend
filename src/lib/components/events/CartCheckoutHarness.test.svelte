<script lang="ts">
	/** The event page's checkout wiring, for tests: flow, controllers and sheet. */
	import { untrack } from 'svelte';
	import { useQueryClient } from '@tanstack/svelte-query';
	import CheckoutSheet from '$lib/components/tickets/CheckoutSheet.svelte';
	import { EventCart } from '$lib/components/tickets/cart.svelte';
	import { CartSeatHoldRegistry } from '$lib/components/tickets/cart-seat-registry.svelte';
	import { applyLoadedCheckboxes } from '$lib/utils/load-checkboxes';
	import { createCartPurchaseFlow } from './cart-purchase-flow.svelte';
	import { createCheckoutController } from './event-checkout-controller.svelte';
	import type { TierSchemaWithId } from '$lib/types/tickets';
	import type { CheckboxSchema, EventDetailSchema } from '$lib/api/generated/types.gen';

	interface Props {
		isAuthenticated: boolean;
		eventBoxes: CheckboxSchema[];
		tiers: TierSchemaWithId[];
		requireTicketNames?: boolean;
		acceptsNotes?: boolean;
		/** Tiers of which the buyer already holds an own ticket. */
		heldTierIds?: string[];
		/** Spies for the buyer's ticket window. */
		refreshUserStatus?: () => Promise<void>;
		setShowMyTicketModal?: (open: boolean) => void;
		refreshHasTickets?: () => Promise<boolean | null>;
		onReady: (api: ReturnType<typeof setup>) => void;
	}

	const props: Props = $props();

	const queryClient = useQueryClient();
	const noop = (): void => undefined;

	function setup() {
		const event = $state({
			id: 'event-1',
			require_ticket_names: props.requireTicketNames ?? false,
			checkboxes: props.eventBoxes,
			accept_rsvp_notes: props.acceptsNotes ?? false
		} as unknown as EventDetailSchema);
		const tiers = $state(props.tiers);
		const cart = new EventCart({
			remainingFor: () => undefined,
			eventRemaining: () => null,
			eventCheckboxes: () => event.checkboxes,
			acceptsNotes: () => event.accept_rsvp_notes,
			holdsOwnTicket: (tierId) => props.heldTierIds?.includes(tierId) ?? false
		});
		const registry = new CartSeatHoldRegistry();
		const flow = createCartPurchaseFlow({
			event,
			eventId: 'event-1',
			eventToken: 'invite-token',
			queryClient,
			isAuthenticated: props.isAuthenticated,
			cart,
			registry,
			getInitialDiscountCode: () => '',
			getTicketHolderDefaultName: () => 'Ada',
			refreshUserStatus: props.refreshUserStatus ?? (async () => undefined),
			setShowMyTicketModal: props.setShowMyTicketModal ?? noop,
			refreshHasTickets: props.refreshHasTickets ?? (async () => true),
			onCheckboxesReloaded: (loaded) => applyLoadedCheckboxes(event, tiers, loaded)
		});
		const tickets = createCheckoutController({
			eventId: 'event-1',
			queryClient,
			getUserTickets: () => [],
			setUserStatus: noop,
			setShowMyTicketModal: noop,
			captureReservationRelease: () => flow.captureRelease()
		});
		return { event, tiers, cart, registry, flow, tickets };
	}

	const api = setup();
	const { cart, registry, flow } = api;
	untrack(() => props.onReady(api));
</script>

{#if !cart.isEmpty}
	<CheckoutSheet
		bind:open={flow.showCheckoutSheet}
		{cart}
		eventId="event-1"
		requireTicketNames={props.requireTicketNames ?? false}
		isAuthenticated={flow.isAuthenticated}
		authToken={null}
		waivesPurchase={false}
		organizationSlug="acme"
		isProcessing={flow.isProcessing}
		purchaseError={flow.cartPurchaseError}
		onConfirm={flow.handleSheetConfirm}
		{registry}
		identity={flow.isAuthenticated ? undefined : flow.guestIdentity}
		checkboxes={flow.checkboxes}
		persons={flow.persons}
	/>
{/if}
