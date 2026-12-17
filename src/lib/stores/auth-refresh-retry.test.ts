import { describe, it, expect, vi } from 'vitest';
import {
	RefreshNetworkError,
	RefreshResponseError,
	RefreshRetry,
	isCapacityRefreshError,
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

describe('responseAfterFailedRefresh (#1496, #1500)', () => {
	const original = new Response(null, { status: 401 });

	it('answers 503 while the session is alive, so the caller treats it as transient', () => {
		expect(responseAfterFailedRefresh(true, original).status).toBe(503);
	});

	it('keeps the original 401 once the session is gone', () => {
		expect(responseAfterFailedRefresh(false, original)).toBe(original);
	});
});

describe('isCapacityRefreshError (#1500)', () => {
	it.each([429, 502, 503, 504])('treats a %i as capacity (retried without a limit)', (status) => {
		expect(isCapacityRefreshError(new RefreshResponseError(status))).toBe(true);
	});

	it('treats no response as capacity', () => {
		expect(isCapacityRefreshError(new RefreshNetworkError(new TypeError('x')))).toBe(true);
	});

	it.each([500, 501, 401])('does not treat a %i as capacity', (status) => {
		expect(isCapacityRefreshError(new RefreshResponseError(status))).toBe(false);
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
