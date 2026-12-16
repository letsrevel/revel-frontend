import { describe, it, expect, vi } from 'vitest';
import {
	RefreshNetworkError,
	RefreshResponseError,
	RefreshRetry,
	isFetchBlocked,
	responseAfterFailedRefresh
} from './auth-refresh-retry';

describe('isFetchBlocked (#1496)', () => {
	it('sees a blocked request through the refresh wrapper', () => {
		expect(isFetchBlocked(new RefreshNetworkError(new TypeError('Failed to fetch')))).toBe(true);
	});

	it('still sees a bare blocked request', () => {
		expect(isFetchBlocked(new TypeError('Failed to fetch'))).toBe(true);
	});

	it('ignores other failures', () => {
		expect(isFetchBlocked(new RefreshNetworkError(new TypeError('network error')))).toBe(false);
		expect(isFetchBlocked(new RefreshResponseError(502))).toBe(false);
		expect(isFetchBlocked(new Error('Failed to fetch'))).toBe(false);
	});
});

describe('responseAfterFailedRefresh (#1496)', () => {
	const original = new Response(null, { status: 401 });

	it.each([
		['no response', new RefreshNetworkError(new TypeError('Failed to fetch'))],
		['a 502', new RefreshResponseError(502)],
		['a 429', new RefreshResponseError(429)]
	])('answers 503 after %s, so the caller treats it as transient', (_label, error) => {
		expect(responseAfterFailedRefresh(error, original).status).toBe(503);
	});

	it.each([
		['a rejected refresh', new RefreshResponseError(401)],
		['a 200 without a token', new Error('No access token returned')]
	])('keeps the original 401 after %s', (_label, error) => {
		expect(responseAfterFailedRefresh(error, original)).toBe(original);
	});
});

describe('RefreshRetry.schedule (#1496)', () => {
	it('keeps a queued retry when more callers fail, so the ladder does not climb per caller', async () => {
		vi.useFakeTimers();
		const refresh = vi.fn(async () => undefined);
		const retry = new RefreshRetry({ refresh, shouldRefreshOnWake: () => false });

		retry.schedule(); // first rung: 2 s
		retry.schedule(); // a second failing caller
		await vi.advanceTimersByTimeAsync(2_100);

		expect(refresh).toHaveBeenCalledTimes(1);
		retry.cancel();
		vi.useRealTimers();
	});
});
