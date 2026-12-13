import { describe, it, expect, vi, beforeEach } from 'vitest';

const listEvents = vi.hoisted(() => vi.fn());
const logError = vi.hoisted(() => vi.fn());

vi.mock('$lib/api/generated', () => ({ eventpublicdiscoveryListEvents: listEvents }));
vi.mock('$lib/server/logger', () => ({ log: { error: logError } }));

import { loadOrgWarningCounts } from './org-warning-counts';

const fetchStub = vi.fn() as unknown as typeof fetch;
const opts = { orgId: 'org-1', accessToken: 'tok', fetch: fetchStub };

function row(visibility: string, status: string, inSeries = false) {
	return { visibility, status, event_series: inSeries ? { id: 's', name: 'S' } : null };
}

describe('loadOrgWarningCounts', () => {
	beforeEach(() => {
		listEvents.mockReset();
		logError.mockReset();
	});

	it('calls the list once with the org, page size 100, order by start and the bearer header', async () => {
		listEvents.mockResolvedValue({ data: { results: [], next: null } });
		await loadOrgWarningCounts(opts);
		expect(listEvents).toHaveBeenCalledTimes(1);
		expect(listEvents).toHaveBeenCalledWith({
			fetch: fetchStub,
			query: { organization: 'org-1', page_size: 100, order_by: 'start' },
			headers: { Authorization: 'Bearer tok' },
			signal: expect.any(AbortSignal)
		});
	});

	it('fails open (null) when the advisory request times out', async () => {
		listEvents.mockRejectedValue(new DOMException('The operation timed out.', 'TimeoutError'));
		expect(await loadOrgWarningCounts(opts)).toBeNull();
	});

	it('counts only public/unlisted/private rows with status open/closed', async () => {
		listEvents.mockResolvedValue({
			data: {
				results: [
					row('public', 'open'),
					row('unlisted', 'closed', true),
					row('public', 'draft'),
					row('public', 'cancelled', true),
					row('private', 'open'),
					row('members-only', 'open', true),
					row('staff-only', 'open')
				],
				next: null
			}
		});
		expect(await loadOrgWarningCounts(opts)).toEqual({
			publicEventCount: 3,
			inSeriesCount: 1,
			partial: false
		});
	});

	it('marks the counts partial when there is a next page', async () => {
		listEvents.mockResolvedValue({
			data: { results: [row('public', 'open')], next: 'http://x/?page=2' }
		});
		const result = await loadOrgWarningCounts(opts);
		expect(result).toMatchObject({ publicEventCount: 1, partial: true });
		expect(listEvents).toHaveBeenCalledTimes(1);
	});

	it('returns null on an API error', async () => {
		listEvents.mockResolvedValue({ error: { detail: 'x' }, data: undefined });
		expect(await loadOrgWarningCounts(opts)).toBeNull();
		expect(logError).toHaveBeenCalled();
	});

	it('returns null when the call throws', async () => {
		listEvents.mockRejectedValue(new Error('boom'));
		expect(await loadOrgWarningCounts(opts)).toBeNull();
	});

	describe('first page with no visible rows and a next page', () => {
		const first = { data: { results: [row('members-only', 'open')], next: 'http://x/?page=2' } };
		const count = (n: number) => ({ data: { count: n, results: [], next: null } });

		it('makes six page_size 1 count calls, one per visibility and status', async () => {
			listEvents.mockResolvedValueOnce(first).mockResolvedValue(count(1));
			await loadOrgWarningCounts(opts);
			expect(listEvents).toHaveBeenCalledTimes(7);
			const queries = listEvents.mock.calls.slice(1).map((c) => c[0].query);
			for (const q of queries) {
				expect(q).toMatchObject({ organization: 'org-1', page_size: 1 });
			}
			expect(queries.map((q) => `${q.visibility}/${q.status}`).sort()).toEqual([
				'private/closed',
				'private/open',
				'public/closed',
				'public/open',
				'unlisted/closed',
				'unlisted/open'
			]);
		});

		it('sums the counts exactly and reports no series and no partial', async () => {
			listEvents
				.mockResolvedValueOnce(first)
				.mockResolvedValueOnce(count(3))
				.mockResolvedValueOnce(count(0))
				.mockResolvedValueOnce(count(5))
				.mockResolvedValueOnce(count(2))
				.mockResolvedValueOnce(count(4))
				.mockResolvedValueOnce(count(1));
			expect(await loadOrgWarningCounts(opts)).toEqual({
				publicEventCount: 15,
				inSeriesCount: 0,
				partial: false
			});
		});

		it('returns null when one count call fails, never a partial sum', async () => {
			listEvents
				.mockResolvedValueOnce(first)
				.mockResolvedValueOnce(count(3))
				.mockResolvedValueOnce({ error: { detail: 'x' }, data: undefined })
				.mockResolvedValueOnce(count(5))
				.mockResolvedValueOnce(count(2))
				.mockResolvedValueOnce(count(4))
				.mockResolvedValueOnce(count(1));
			expect(await loadOrgWarningCounts(opts)).toBeNull();
			expect(logError).toHaveBeenCalled();
		});

		it('returns null when one count call throws', async () => {
			listEvents
				.mockResolvedValueOnce(first)
				.mockResolvedValue(count(1))
				.mockRejectedValueOnce(new Error('boom'));
			expect(await loadOrgWarningCounts(opts)).toBeNull();
		});

		it('passes one shared AbortSignal to the page call and every count call', async () => {
			listEvents.mockResolvedValueOnce(first).mockResolvedValue(count(1));
			await loadOrgWarningCounts(opts);
			const signals = listEvents.mock.calls.map((c) => c[0].signal);
			expect(signals).toHaveLength(7);
			expect(signals[0]).toBeInstanceOf(AbortSignal);
			expect(new Set(signals).size).toBe(1);
		});

		it('does not count when the first page has visible rows or no next page', async () => {
			listEvents.mockResolvedValue({
				data: { results: [row('members-only', 'open')], next: null }
			});
			expect(await loadOrgWarningCounts(opts)).toMatchObject({
				publicEventCount: 0,
				partial: false
			});
			expect(listEvents).toHaveBeenCalledTimes(1);
		});
	});
});
