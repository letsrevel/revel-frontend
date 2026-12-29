import { describe, it, expect, vi, beforeEach } from 'vitest';
import { QueryClient } from '@tanstack/svelte-query';
import {
	eventintegrationsListListings,
	eventpublicdetailsGetEvent,
	questionnaireListOrgQuestionnaires
} from '$lib/api/generated/sdk.gen';
import type { EventListingSchema } from '$lib/api/generated/types.gen';
import { livePlatforms, saleStopNote } from './live-listings';

vi.mock('$lib/api/generated/sdk.gen', () => ({
	eventintegrationsListListings: vi.fn(),
	eventpublicdetailsGetEvent: vi.fn(),
	questionnaireListOrgQuestionnaires: vi.fn()
}));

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
const event = {
	id: 'e1',
	status: 'open',
	event_type: 'public',
	visibility: 'public',
	organization: { id: 'o1' },
	event_series: { id: 's1' }
};
const ask = (e = event, status: 'open' | 'closed' = 'closed') =>
	saleStopNote(new QueryClient({ defaultOptions: { queries: { retry: 2 } } }), e as never, status);

beforeEach(() => {
	vi.mocked(eventintegrationsListListings).mockReset();
});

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

describe('saleStopNote', () => {
	it('names all platforms', async () => {
		vi.mocked(eventintegrationsListListings).mockResolvedValue(
			ok([listing('Eventbrite', {}), listing('Other', {})])
		);
		const message = await ask();
		expect(message).toContain('stops the ticket sales on Eventbrite, Other.');
	});

	it('does not ask the backend when the saved event blocks already', async () => {
		expect(await ask({ ...event, visibility: 'private' })).toBe('');
		expect(eventintegrationsListListings).not.toHaveBeenCalled();
	});

	it('gives no warning when the request fails, without a retry', async () => {
		vi.mocked(eventintegrationsListListings).mockResolvedValue({ error: {} } as never);
		expect(await ask()).toBe('');
		expect(eventintegrationsListListings).toHaveBeenCalledOnce();
	});

	describe('for the publication of a draft', () => {
		const draft = { ...event, status: 'draft' };
		const screenedBy = (key: 'event_id' | 'event_series_id' | null, status = 'published') =>
			vi.mocked(questionnaireListOrgQuestionnaires).mockImplementation((({
				query
			}: {
				query: Record<string, string>;
			}) =>
				Promise.resolve({
					data: {
						results:
							key && query[key]
								? [{ questionnaire_type: 'admission', questionnaire: { status } }]
								: []
					}
				})) as never);

		const hasBox = (required: boolean | null) =>
			vi.mocked(eventpublicdetailsGetEvent).mockResolvedValue({
				data: { checkboxes: required === null ? [] : [{ id: 'b1', text: 'Rules', required }] }
			} as never);

		beforeEach(() => {
			vi.mocked(eventintegrationsListListings).mockResolvedValue(ok([listing('Eventbrite', {})]));
			screenedBy(null);
			hasBox(null);
		});

		it('warns for a required checkbox of the event, not for an optional one', async () => {
			hasBox(true);
			expect(await ask(draft, 'open')).toContain('Eventbrite');
			expect(eventpublicdetailsGetEvent).toHaveBeenCalledWith({ path: { event_id: 'e1' } });
			hasBox(false);
			expect(await ask(draft, 'open')).toBe('');
		});

		it('warns for a hidden event', async () => {
			expect(await ask({ ...draft, visibility: 'private' }, 'open')).toContain('Eventbrite');
		});

		it.each(['event_id', 'event_series_id'] as const)(
			'warns when a questionnaire found by %s screens the event',
			async (key) => {
				screenedBy(key);
				expect(await ask(draft, 'open')).toContain('Eventbrite');
			}
		);

		it('does not warn for an open event or an unpublished questionnaire', async () => {
			expect(await ask(draft, 'open')).toBe('');
			screenedBy('event_id', 'draft');
			expect(await ask(draft, 'open')).toBe('');
		});
	});
});
