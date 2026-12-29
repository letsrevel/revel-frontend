<script lang="ts">
	/** The event page's checkout wiring, for tests: flow, controllers and sheet. */
	import { untrack } from 'svelte';
	import { useQueryClient } from '@tanstack/svelte-query';
	import CheckoutSheet from '$lib/components/tickets/CheckoutSheet.svelte';
	import { EventCart } from '$lib/components/tickets/cart.svelte';
	import { CartSeatHoldRegistry } from '$lib/components/tickets/cart-seat-registry.svelte';
	import { createCartPurchaseFlow } from './cart-purchase-flow.svelte';
	import { createCheckoutController } from './event-checkout-controller.svelte';
	import type { TierSchemaWithId } from '$lib/types/tickets';
	import type { CheckboxSchema, EventDetailSchema } from '$lib/api/generated/types.gen';

	interface Props {
		isAuthenticated: boolean;
		eventBoxes: CheckboxSchema[];
		tiers: TierSchemaWithId[];
		onReady: (api: ReturnType<typeof setup>) => void;
	}

	const props: Props = $props();

	const queryClient = useQueryClient();
	const noop = (): void => undefined;

	function setup() {
		const event = $state({
			id: 'event-1',
			require_ticket_names: false,
			checkboxes: props.eventBoxes
		} as unknown as EventDetailSchema);
		const tiers = $state(props.tiers);
		const cart = new EventCart({
			remainingFor: () => undefined,
			eventRemaining: () => null,
			eventCheckboxes: () => event.checkboxes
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
			refreshUserStatus: async () => undefined,
			setShowMyTicketModal: noop,
			onCheckboxesReloaded: (loaded) => {
				event.checkboxes = loaded.event;
				for (const tier of tiers) tier.checkboxes = loaded.tiers[tier.id] ?? tier.checkboxes;
			}
		});
		const tickets = createCheckoutController({
			eventId: 'event-1',
			queryClient,
			getUserTickets: () => [],
			setUserStatus: noop,
			setShowMyTicketModal: noop,
			onReservationCancelled: () => flow.releaseReservation()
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
		requireTicketNames={false}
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
	/>
{/if}
