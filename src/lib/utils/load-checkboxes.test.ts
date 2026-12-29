import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
	eventpublicdetailsGetEvent,
	eventpublicticketsListTiers
} from '$lib/api/generated/sdk.gen';
import { loadEventCheckboxes } from './load-checkboxes';

vi.mock('$lib/api/generated/sdk.gen', () => ({
	eventpublicdetailsGetEvent: vi.fn(),
	eventpublicticketsListTiers: vi.fn()
}));

const getEvent = vi.mocked(eventpublicdetailsGetEvent);
const listTiers = vi.mocked(eventpublicticketsListTiers);
const box = { id: 'a', text: 'A', required: true };

function answer(data: unknown, error?: unknown): never {
	return Promise.resolve({ data, error }) as never;
}

beforeEach(() => {
	vi.resetAllMocks();
	getEvent.mockReturnValue(answer({ checkboxes: [box] }));
	listTiers.mockReturnValue(answer([{ id: 't1', checkboxes: [box] }, { id: 't2' }]));
});

describe('loadEventCheckboxes', () => {
	it('returns the event boxes and the boxes by tier', async () => {
		await expect(loadEventCheckboxes({ eventId: 'e', withTiers: true })).resolves.toEqual({
			event: [box],
			tiers: { t1: [box], t2: [] }
		});
		expect(getEvent).toHaveBeenCalledWith({ path: { event_id: 'e' } });
		expect(listTiers).toHaveBeenCalledWith({ path: { event_id: 'e' } });
	});

	it('sends the event token header on both requests', async () => {
		await loadEventCheckboxes({ eventId: 'e', eventToken: 'tok', withTiers: true });
		const expected = { path: { event_id: 'e' }, headers: { 'X-Event-Token': 'tok' } };
		expect(getEvent).toHaveBeenCalledWith(expected);
		expect(listTiers).toHaveBeenCalledWith(expected);
	});

	it('does not ask for tiers without withTiers, and reads a missing key as none', async () => {
		getEvent.mockReturnValue(answer({}));
		await expect(loadEventCheckboxes({ eventId: 'e', withTiers: false })).resolves.toEqual({
			event: [],
			tiers: {}
		});
		expect(listTiers).not.toHaveBeenCalled();
	});

	it('throws when the event request fails', async () => {
		getEvent.mockReturnValue(answer(undefined, { detail: 'no' }));
		await expect(loadEventCheckboxes({ eventId: 'e', withTiers: true })).rejects.toThrow();
	});

	it('throws when the tier request fails', async () => {
		listTiers.mockReturnValue(answer(undefined, { detail: 'no' }));
		await expect(loadEventCheckboxes({ eventId: 'e', withTiers: true })).rejects.toThrow();
	});
});
