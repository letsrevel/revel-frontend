import { describe, it, expect, vi } from 'vitest';
import type { QueryClient } from '@tanstack/svelte-query';
import { invalidateSeries, invalidateOccurrences } from './event-series';
import { seriesPassQueryKeys } from './series-passes';

function fakeClient() {
	const invalidateQueries = vi.fn().mockResolvedValue(undefined);
	return { client: { invalidateQueries } as unknown as QueryClient, invalidateQueries };
}

describe('event-series invalidation', () => {
	it.each([
		['invalidateSeries', invalidateSeries],
		['invalidateOccurrences', invalidateOccurrences]
	])('%s also invalidates the series-pass admin list', async (_name, fn) => {
		const { client, invalidateQueries } = fakeClient();
		await fn(client, 'org', 'series-1');
		expect(invalidateQueries).toHaveBeenCalledWith({
			queryKey: seriesPassQueryKeys.adminList('series-1')
		});
	});
});
