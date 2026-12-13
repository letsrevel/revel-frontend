import { describe, it, expect, vi, beforeEach } from 'vitest';
import { orgFaqApi } from './org-faq-api';
import { seriesFaqApi } from './series-faq-api';

const sdk = vi.hoisted(() => ({
	organizationadmincoreGetOrganization: vi.fn(),
	organizationadmincoreUpdateOrganizationFaq: vi.fn(),
	eventseriesGetEventSeries: vi.fn(),
	eventseriesadminUpdateEventSeriesFaq: vi.fn()
}));
vi.mock('$lib/api/generated/sdk.gen', () => sdk);

const entries = [{ question: 'Q', answer: 'A' }];
const res = (status: number, etag: string, data?: object) => ({
	data,
	error: status >= 400 ? { detail: 'x' } : undefined,
	response: new Response(null, { status, headers: { ETag: etag } })
});

describe('FAQ scope API wrappers', () => {
	beforeEach(() => vi.clearAllMocks());

	it('org: sends entries, bearer token and If-Match, and maps the response', async () => {
		sdk.organizationadmincoreUpdateOrganizationFaq.mockResolvedValue(
			res(200, '"v2"', { faq: entries })
		);
		const out = await orgFaqApi('acme', () => 'tok').save(entries, '"v1"');
		expect(sdk.organizationadmincoreUpdateOrganizationFaq).toHaveBeenCalledWith({
			path: { slug: 'acme' },
			body: { entries },
			headers: { Authorization: 'Bearer tok', 'If-Match': '"v1"' }
		});
		expect(out).toMatchObject({ entries, etag: '"v2"', status: 200 });
	});

	it('org: maps a 412 and reloads entries with the ETag', async () => {
		sdk.organizationadmincoreUpdateOrganizationFaq.mockResolvedValue(res(412, '"v3"'));
		expect((await orgFaqApi('acme', () => 't').save(entries, null)).status).toBe(412);
		sdk.organizationadmincoreGetOrganization.mockResolvedValue(res(200, '"v4"', { faq: entries }));
		expect(await orgFaqApi('acme', () => 't').reload()).toEqual({ entries, etag: '"v4"' });
	});

	it('series: sends entries and If-Match, and reloads from the public series', async () => {
		sdk.eventseriesadminUpdateEventSeriesFaq.mockResolvedValue(res(200, '"s2"', { faq: entries }));
		const api = seriesFaqApi('s-1', () => 'tok');
		await api.save(entries, '"s1"');
		expect(sdk.eventseriesadminUpdateEventSeriesFaq).toHaveBeenCalledWith({
			path: { series_id: 's-1' },
			body: { entries },
			headers: { Authorization: 'Bearer tok', 'If-Match': '"s1"' }
		});
		sdk.eventseriesGetEventSeries.mockResolvedValue(res(200, '"s3"', { faq: entries }));
		expect(await api.reload()).toEqual({ entries, etag: '"s3"' });
	});
});
