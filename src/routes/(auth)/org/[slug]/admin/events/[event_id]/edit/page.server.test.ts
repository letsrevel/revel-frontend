import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('$lib/server/logger', () => ({
	log: { debug: vi.fn(), info: vi.fn(), warning: vi.fn(), error: vi.fn() }
}));
vi.mock('$lib/api', () => ({
	eventadmincoreGetEventAdmin: vi.fn(),
	eventpublicdetailsGetEvent: vi.fn(),
	userpreferencesGetGeneralPreferences: vi.fn(async () => ({ data: undefined })),
	dashboardDashboardEventSeries: vi.fn(async () => ({ data: undefined }))
}));

import { load } from './+page.server';
import { eventadmincoreGetEventAdmin, eventpublicdetailsGetEvent } from '$lib/api';

const EVENT = { id: 'ev-1', name: 'Gala', organization: { slug: 'acme' } };

function withHeaders(data: unknown, status: number, etag: string | null) {
	const headers = new Headers();
	if (etag) headers.set('ETag', etag);
	return { data, error: data ? undefined : { detail: 'no' }, response: { status, headers } };
}

type LoadEvent = Parameters<typeof load>[0];

function loadEvent(): LoadEvent {
	return {
		parent: async () => ({ organization: { slug: 'acme', city: null } }),
		params: { slug: 'acme', event_id: 'ev-1' },
		locals: { user: { accessToken: 'tok' } },
		fetch
	} as unknown as LoadEvent;
}

// #1400: the editor needs the ETag of the event it loads, to send it back as If-Match.
describe('edit page load: event ETag', () => {
	beforeEach(() => vi.clearAllMocks());

	it('loads with the admin GET and returns its ETag', async () => {
		vi.mocked(eventadmincoreGetEventAdmin).mockResolvedValue(
			withHeaders(EVENT, 200, '"1767225600000000"') as never
		);
		const data = (await load(loadEvent())) as { event: unknown; eventEtag: string | null };
		expect(data.event).toEqual(EVENT);
		expect(data.eventEtag).toBe('"1767225600000000"');
		expect(eventpublicdetailsGetEvent).not.toHaveBeenCalled();
	});

	it('falls back to the public GET with no ETag when the admin GET is refused', async () => {
		vi.mocked(eventadmincoreGetEventAdmin).mockResolvedValue(
			withHeaders(undefined, 403, null) as never
		);
		vi.mocked(eventpublicdetailsGetEvent).mockResolvedValue(
			withHeaders(EVENT, 200, '"should-not-be-used"') as never
		);
		const data = (await load(loadEvent())) as { event: unknown; eventEtag: string | null };
		expect(data.event).toEqual(EVENT);
		expect(data.eventEtag).toBeNull();
	});

	it('is a 404 when neither GET returns the event', async () => {
		vi.mocked(eventadmincoreGetEventAdmin).mockResolvedValue(
			withHeaders(undefined, 404, null) as never
		);
		vi.mocked(eventpublicdetailsGetEvent).mockResolvedValue(
			withHeaders(undefined, 404, null) as never
		);
		await expect(load(loadEvent())).rejects.toMatchObject({ status: 404 });
	});
});
