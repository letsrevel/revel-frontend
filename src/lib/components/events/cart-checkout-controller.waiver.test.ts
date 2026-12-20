import { describe, it, expect, vi } from 'vitest';
import type { QueryClient } from '@tanstack/svelte-query';

// Drive only the success handler: mutateAsync hands a canned checkout response
// straight to the mutation's onSuccess, as TanStack would after a 200.
const checkoutResponse = vi.hoisted(() => ({
	current: null as unknown
}));
vi.mock('@tanstack/svelte-query', () => ({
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
		const invalidateQueries = vi.fn();
		const controller = createCartCheckoutController({
			eventId: 'evt-1',
			queryClient: { invalidateQueries } as unknown as QueryClient,
			refreshUserStatus: async () => undefined,
			setShowMyTicketModal: vi.fn(),
			onPurchaseComplete: vi.fn()
		});
		checkoutResponse.current = { tickets: [{ id: 't1', status: 'active' }] };

		await controller.checkoutCart({ items: [] });

		expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: invitationWaiverKey('evt-1') });
		vi.useRealTimers();
	});
});
