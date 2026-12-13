import { describe, it, expect, vi } from 'vitest';

const { warning } = vi.hoisted(() => ({ warning: vi.fn() }));
vi.mock('$lib/server/logger', () => ({ log: { warning } }));

const { getSeries, getOrg } = vi.hoisted(() => ({ getSeries: vi.fn(), getOrg: vi.fn() }));
vi.mock('$lib/api', () => ({
	eventseriesGetEventSeries: getSeries,
	organizationGetOrganization: getOrg
}));

import { loadScopeFaq, startEventParentFaqs } from './faq';

const entry = { question: 'Q?', answer: 'A' };

describe('loadScopeFaq', () => {
	it('returns the faq of a 200 answer', async () => {
		const res = { data: { faq: [entry] }, response: { status: 200 } };
		expect(await loadScopeFaq(Promise.resolve(res), 'series')).toEqual([entry]);
	});

	it('returns [] when the answer has no faq', async () => {
		const res = { data: {}, response: { status: 200 } };
		expect(await loadScopeFaq(Promise.resolve(res), 'series')).toEqual([]);
	});

	it('returns [] silently for a 404', async () => {
		warning.mockClear();
		const res = { data: undefined, response: { status: 404 } };
		expect(await loadScopeFaq(Promise.resolve(res), 'org')).toEqual([]);
		expect(warning).not.toHaveBeenCalled();
	});

	it('returns [] and warns on a thrown error', async () => {
		warning.mockClear();
		expect(await loadScopeFaq(Promise.reject(new Error('boom')), 'org')).toEqual([]);
		expect(warning).toHaveBeenCalledOnce();
	});

	it('returns [] and warns on a network failure without a response', async () => {
		warning.mockClear();
		const res = { data: undefined, response: undefined };
		expect(await loadScopeFaq(Promise.resolve(res), 'org')).toEqual([]);
		expect(warning).toHaveBeenCalledOnce();
	});
});

describe('startEventParentFaqs', () => {
	const headers = { Authorization: 'Bearer t' };

	it('starts both requests and resolves both lists', async () => {
		getSeries.mockReset().mockResolvedValue({ data: { faq: [entry] }, response: { status: 200 } });
		getOrg.mockReset().mockResolvedValue({
			data: { faq: [{ question: 'O?', answer: 'o' }] },
			response: { status: 200 }
		});
		const out = startEventParentFaqs({
			fetch: globalThis.fetch,
			headers,
			event: { event_series: { id: 's-1' }, organization: { slug: 'acme' } }
		});
		// Both calls start before anything is awaited.
		expect(getSeries).toHaveBeenCalledWith(expect.objectContaining({ path: { series_id: 's-1' } }));
		expect(getOrg).toHaveBeenCalledWith(expect.objectContaining({ path: { slug: 'acme' } }));
		expect(await out.seriesFaq).toEqual([entry]);
		expect(await out.organizationFaq).toEqual([{ question: 'O?', answer: 'o' }]);
	});

	it('gives [] for the series without calling the series SDK when the event has none', async () => {
		getSeries.mockReset();
		getOrg.mockReset().mockResolvedValue({ data: { faq: [] }, response: { status: 200 } });
		const out = startEventParentFaqs({
			fetch: globalThis.fetch,
			headers,
			event: { event_series: null, organization: { slug: 'acme' } }
		});
		expect(await out.seriesFaq).toEqual([]);
		expect(getSeries).not.toHaveBeenCalled();
	});

	it('gives [] when a parent read stalls past the deadline', async () => {
		warning.mockClear();
		// A call that never settles on its own and only ends when its signal aborts.
		const stalls = (opts: { signal?: AbortSignal }) =>
			new Promise((_, reject) => {
				opts.signal?.addEventListener('abort', () => reject(opts.signal?.reason));
			});
		getSeries.mockReset().mockImplementation(stalls);
		getOrg.mockReset().mockImplementation(stalls);
		const out = startEventParentFaqs({
			fetch: globalThis.fetch,
			headers,
			event: { event_series: { id: 's-1' }, organization: { slug: 'acme' } },
			timeoutMs: 20
		});
		expect(await out.seriesFaq).toEqual([]);
		expect(await out.organizationFaq).toEqual([]);
		expect(getSeries.mock.calls[0][0].signal).toBeInstanceOf(AbortSignal);
	});
});
