import { describe, it, expect, vi } from 'vitest';
import { QueryClient } from '@tanstack/svelte-query';

// Drive only the success handler: mutateAsync hands a canned checkout response
// straight to the mutation's onSuccess, as TanStack would after a 200.
const checkoutResponse = vi.hoisted(() => ({
	current: null as unknown
}));
vi.mock('@tanstack/svelte-query', async (importOriginal) => ({
	...(await importOriginal<typeof import('@tanstack/svelte-query')>()),
	createMutation: (build: () => { onSuccess: (d: unknown) => Promise<void> | void }) => ({
		mutateAsync: async () => build().onSuccess(checkoutResponse.current)
	})
}));
vi.mock('./cart-checkout-machinery', () => ({
	createCheckoutMachinery: () => ({
		reservationRetry: { wouldResume: () => false },
		resumeHeldCheckout: vi.fn(),
		withCheckoutSessionUrl: vi.fn()
	})
}));
vi.mock('svelte-sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('$lib/api', () => ({ eventpublicticketsMultiTierCheckout: vi.fn() }));

import { createCartCheckoutController } from './cart-checkout-controller.svelte';
import { invitationWaiverKey } from '$lib/components/tickets/invitation-waiver.svelte';

describe('cart checkout success: invitation waiver cache (#1530)', () => {
	it('invalidates the waiver query after tickets are issued inline', async () => {
		vi.useFakeTimers();
		// A real client: the check is that the controller's own invalidation reaches
		// the waiver's cache entry, whatever prefix it uses.
		const queryClient = new QueryClient();
		const key = [...invitationWaiverKey('evt-1'), 'auth'];
		queryClient.setQueryData(key, { results: [{ waives_purchase: true }] });
		const controller = createCartCheckoutController({
			eventId: 'evt-1',
			queryClient: queryClient as never,
			refreshUserStatus: async () => undefined,
			setShowMyTicketModal: vi.fn(),
			onPurchaseComplete: vi.fn()
		});
		checkoutResponse.current = { tickets: [{ id: 't1', status: 'active' }] };

		await controller.checkoutCart({ items: [] });

		expect(queryClient.getQueryState(key)?.isInvalidated).toBe(true);
		vi.useRealTimers();
	});
});

describe('invitation waiver key contract (#1530)', () => {
	it('is invalidated by the event-status prefix every ticket-changing path uses', async () => {
		// Cancel, reservation and failed-session paths invalidate ['event-status', id].
		const queryClient = new QueryClient();
		const key = [...invitationWaiverKey('evt-1'), 'auth'];
		queryClient.setQueryData(key, { results: [] });
		await queryClient.invalidateQueries({ queryKey: ['event-status', 'evt-1'] });
		expect(queryClient.getQueryState(key)?.isInvalidated).toBe(true);
	});
});
