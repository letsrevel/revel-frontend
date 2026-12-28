import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { QueryClient } from '@tanstack/svelte-query';
import { eventintegrationsListListings } from '$lib/api/generated/sdk.gen';
import type { EventListingSchema } from '$lib/api/generated/types.gen';
import { closeConfirmMessage, LISTINGS_WAIT_MS, livePlatforms } from './live-listings';

vi.mock('$lib/api/generated/sdk.gen', () => ({ eventintegrationsListListings: vi.fn() }));

function listing(
	display_name: string,
	link: Record<string, unknown> | null,
	connection_status = 'active'
): EventListingSchema {
	return {
		provider: display_name.toLowerCase(),
		display_name,
		connection_status,
		link: link && { remote_status: 'live', sync_state: 'in_sync', ...link }
	} as unknown as EventListingSchema;
}

const ok = (data: EventListingSchema[]) => ({ data, error: undefined }) as never;
const event = { id: 'e1', status: 'open', event_type: 'public', visibility: 'public' };
const ask = (e = event) =>
	closeConfirmMessage(new QueryClient({ defaultOptions: { queries: { retry: 2 } } }), e, 'Close?');

beforeEach(() => {
	vi.mocked(eventintegrationsListListings).mockReset();
});
afterEach(() => vi.useRealTimers());

describe('livePlatforms', () => {
	it('keeps only a live, unbroken listing of an active connection whose sale is not stopped', () => {
		expect(
			livePlatforms([
				listing('Live', {}),
				listing('Failed', { sync_state: 'failed', sync_report: [{ code: 'sale_stop_failed' }] }),
				listing('Draft', { remote_status: 'draft' }),
				listing('Broken', { sync_state: 'broken' }),
				listing('Revoked', {}, 'revoked'),
				listing('Stopped', { sync_state: 'failed', sync_report: [{ code: 'sale_stopped' }] }),
				listing('Unlisted', null)
			])
		).toEqual(['Live', 'Failed']);
	});
});

describe('closeConfirmMessage', () => {
	it('appends the warning with all platform names', async () => {
		vi.mocked(eventintegrationsListListings).mockResolvedValue(
			ok([listing('Eventbrite', {}), listing('Other', {})])
		);
		const message = await ask();
		expect(message.startsWith('Close?\n\n')).toBe(true);
		expect(message).toContain('stops the ticket sales on Eventbrite, Other.');
	});

	it('does not ask the backend when the saved event blocks already', async () => {
		expect(await ask({ ...event, visibility: 'private' })).toBe('Close?');
		expect(eventintegrationsListListings).not.toHaveBeenCalled();
	});

	it('asks without the warning when the request fails, without a retry', async () => {
		vi.mocked(eventintegrationsListListings).mockResolvedValue({ error: {} } as never);
		expect(await ask()).toBe('Close?');
		expect(eventintegrationsListListings).toHaveBeenCalledOnce();
	});

	it('asks without the warning when the request is slow', async () => {
		vi.useFakeTimers();
		vi.mocked(eventintegrationsListListings).mockReturnValue(new Promise(() => undefined) as never);
		let message: string | undefined;
		void ask().then((value) => (message = value));
		await vi.advanceTimersByTimeAsync(LISTINGS_WAIT_MS);
		expect(message).toBe('Close?');
	});
});
