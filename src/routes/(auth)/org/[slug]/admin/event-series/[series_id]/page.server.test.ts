import { describe, it, expect, vi, beforeEach } from 'vitest';

const sdk = vi.hoisted(() => ({
	detail: vi.fn(),
	drift: vi.fn(),
	list: vi.fn(),
	series: vi.fn()
}));
vi.mock('$lib/api', () => ({
	organizationadminrecurringeventsGetSeriesDetail: sdk.detail,
	organizationadminrecurringeventsGetSeriesDrift: sdk.drift,
	eventpublicdiscoveryListEvents: sdk.list,
	eventseriesGetEventSeries: sdk.series
}));
vi.mock('$lib/server/logger', () => ({ log: { warning: vi.fn(), error: vi.fn() } }));

import { load } from './+page.server';

async function run() {
	const event = {
		parent: async () => ({ organization: { slug: 'acme' } }),
		params: { series_id: 's-1' },
		locals: { user: { accessToken: 't' } },
		fetch: globalThis.fetch
	};
	return (await load(event as unknown as Parameters<typeof load>[0])) as {
		faq: unknown;
		faqEtag: string | null;
	};
}

describe('series admin load: FAQ', () => {
	beforeEach(() => {
		sdk.detail.mockReset().mockResolvedValue({ data: { id: 's-1' } });
		sdk.drift.mockReset().mockResolvedValue({ data: { stale_occurrences: [] } });
		sdk.list.mockReset().mockResolvedValue({ data: { results: [] } });
	});

	it('returns the FAQ and its ETag on success', async () => {
		sdk.series.mockReset().mockResolvedValue({
			data: { faq: [{ question: 'Q?', answer: 'A' }] },
			response: new Response(null, { headers: { ETag: '"v1"' } })
		});
		const out = await run();
		expect(out.faq).toEqual([{ question: 'Q?', answer: 'A' }]);
		expect(out.faqEtag).toBe('"v1"');
	});

	it('returns faq null (not []) when the FAQ read fails, so the editor can block', async () => {
		sdk.series.mockReset().mockResolvedValue({ error: { detail: 'x' }, response: { status: 500 } });
		const out = await run();
		expect(out.faq).toBeNull();
		expect(out.faqEtag).toBeNull();
	});

	it('returns faq null when the FAQ read rejects', async () => {
		sdk.series.mockReset().mockRejectedValue(new Error('down'));
		expect((await run()).faq).toBeNull();
	});
});
