import { render, waitFor } from '@testing-library/svelte';
import { QueryClient, onlineManager } from '@tanstack/svelte-query';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import QueryClientTestWrapper from '$lib/test-utils/QueryClientTestWrapper.svelte';
import WaiverProbe from './InvitationWaiverProbe.svelte';
import { shouldProbeWaiver } from './invitation-waiver.svelte';

const sdk = vi.hoisted(() => ({ dashboardDashboardInvitations: vi.fn() }));
vi.mock('$lib/api/generated/sdk.gen', () => sdk);

function setup(
	props: { token: string | null; enabled: boolean },
	client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
) {
	return render(QueryClientTestWrapper, {
		props: {
			client,
			component: WaiverProbe,
			componentProps: props
		}
	});
}

const result = (waives: boolean[]) => ({
	data: { results: waives.map((w) => ({ waives_purchase: w })) }
});

describe('createInvitationWaiver (#1530)', () => {
	beforeEach(() => vi.clearAllMocks());

	it('does not query when disabled (anonymous, guest or no purchasable tiers)', async () => {
		const { getByTestId } = setup({ token: 'tok', enabled: false });
		await new Promise((r) => setTimeout(r, 20));
		expect(sdk.dashboardDashboardInvitations).not.toHaveBeenCalled();
		expect(getByTestId('waiver')).toHaveTextContent('no');
	});

	it('does not query without an access token', async () => {
		setup({ token: null, enabled: true });
		await new Promise((r) => setTimeout(r, 20));
		expect(sdk.dashboardDashboardInvitations).not.toHaveBeenCalled();
	});

	it('is true when an invitation waives the purchase, keeping the endpoint defaults', async () => {
		sdk.dashboardDashboardInvitations.mockResolvedValue(result([false, true]));
		const { getByTestId } = setup({ token: 'tok', enabled: true });
		await waitFor(() => expect(getByTestId('waiver')).toHaveTextContent('yes'));
		const arg = sdk.dashboardDashboardInvitations.mock.calls[0][0];
		expect(arg.query).toEqual({ event_id: 'evt-1' });
	});

	it('is false when no invitation waives the purchase', async () => {
		sdk.dashboardDashboardInvitations.mockResolvedValue(result([false]));
		const { getByTestId } = setup({ token: 'tok', enabled: true });
		await waitFor(() => expect(sdk.dashboardDashboardInvitations).toHaveBeenCalled());
		await new Promise((r) => setTimeout(r, 20));
		expect(getByTestId('waiver')).toHaveTextContent('no');
	});

	it('is false while loading and when the request fails', async () => {
		sdk.dashboardDashboardInvitations.mockResolvedValue({ error: { detail: 'boom' } });
		const { getByTestId } = setup({ token: 'tok', enabled: true });
		expect(getByTestId('waiver')).toHaveTextContent('no');
		await waitFor(() => expect(sdk.dashboardDashboardInvitations).toHaveBeenCalled());
		await new Promise((r) => setTimeout(r, 20));
		expect(getByTestId('waiver')).toHaveTextContent('no');
	});
});

describe('createInvitationWaiver refetch (#1530)', () => {
	it('drops a cached "waived" while a refetch after a ticket change is in flight', async () => {
		const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
		sdk.dashboardDashboardInvitations.mockResolvedValueOnce(result([true]));
		const { getByTestId } = setup({ token: 'tok', enabled: true }, client);
		await waitFor(() => expect(getByTestId('waiver')).toHaveTextContent('yes'));

		// The next answer never arrives: the cached true must not show meanwhile.
		sdk.dashboardDashboardInvitations.mockReturnValueOnce(new Promise(() => undefined));
		void client.invalidateQueries({ queryKey: ['event-status', 'evt-1'] });
		await waitFor(() => expect(getByTestId('waiver')).toHaveTextContent('no'));
	});
});

describe('createInvitationWaiver offline refetch (#1530)', () => {
	afterEach(() => onlineManager.setOnline(true));

	it('drops a cached "waived" while a refetch is paused offline', async () => {
		const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
		sdk.dashboardDashboardInvitations.mockResolvedValueOnce(result([true]));
		const { getByTestId } = setup({ token: 'tok', enabled: true }, client);
		await waitFor(() => expect(getByTestId('waiver')).toHaveTextContent('yes'));

		onlineManager.setOnline(false);
		void client.invalidateQueries({ queryKey: ['event-status', 'evt-1'] });
		await waitFor(() => expect(getByTestId('waiver')).toHaveTextContent('no'));
	});
});

describe('shouldProbeWaiver (#1530)', () => {
	it.each([
		[{ isAuthenticated: true, requiresTicket: true, tierCount: 2 }, true],
		[{ isAuthenticated: false, requiresTicket: true, tierCount: 2 }, false],
		[{ isAuthenticated: true, requiresTicket: false, tierCount: 2 }, false],
		[{ isAuthenticated: true, requiresTicket: true, tierCount: 0 }, false]
	])('%o -> %s', (input, expected) => {
		expect(shouldProbeWaiver(input)).toBe(expected);
	});
});
