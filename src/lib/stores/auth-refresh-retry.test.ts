import { describe, it, expect, vi } from 'vitest';
import {
	RefreshNetworkError,
	RefreshResponseError,
	RefreshRetry,
	STALLED_RESUME_GAP_MS,
	isCapacityRefreshError,
	switchesIdentity,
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

describe('RefreshRetry.resume (#1500)', () => {
	it('resumes a stalled refresh at most once per gap, however many callers ask', async () => {
		vi.useFakeTimers();
		const refresh = vi.fn(async () => undefined);
		const retry = new RefreshRetry({ refresh, shouldRefreshOnWake: () => false });
		const serverError = new RefreshResponseError(500);
		for (let i = 0; i < 3; i++) {
			if (i > 0) await vi.advanceTimersByTimeAsync(60_000); // the scheduled retry fires
			expect(retry.handleFailure(serverError)).toBe(true); // ...and fails again
		}
		expect(retry.stalled).toBe(true);
		refresh.mockClear();

		for (let i = 0; i < 20; i++) retry.resume(); // a burst of 401s right after the stall
		expect(refresh).not.toHaveBeenCalled();

		// The request is kept: one run when the gap ends, not one per caller.
		await vi.advanceTimersByTimeAsync(STALLED_RESUME_GAP_MS);
		expect(refresh).toHaveBeenCalledTimes(1);
		retry.cancel();
		vi.useRealTimers();
	});
});

describe('switchesIdentity', () => {
	const jwt = (claims: Record<string, unknown>): string =>
		`h.${btoa(JSON.stringify({ exp: 9_999_999_999, ...claims }))}.s`;

	it('is a switch when the refreshed token is another user', () => {
		expect(switchesIdentity(jwt({ user_id: 'a' }), 'a', jwt({ user_id: 'b' }))).toBe(true);
	});

	it('is a switch when only the loaded profile is another user', () => {
		expect(switchesIdentity(null, 'a', jwt({ user_id: 'b' }))).toBe(true);
	});

	it('is not a switch for the same user', () => {
		expect(switchesIdentity(jwt({ user_id: 'a', jti: '1' }), 'a', jwt({ user_id: 'a' }))).toBe(
			false
		);
	});

	it('fails safe: a known identity followed by an unreadable one is a switch', () => {
		expect(switchesIdentity(jwt({ user_id: 'a' }), 'a', jwt({ user_id: 42 }))).toBe(true);
		expect(switchesIdentity('not-a-jwt', undefined, jwt({ user_id: 'b' }))).toBe(true);
	});

	it('is not a switch when neither token has a readable identity (no reload loop)', () => {
		expect(switchesIdentity(jwt({ user_id: 42 }), 'a', jwt({ user_id: 42, jti: '2' }))).toBe(false);
	});

	it('reads the user id the same way as the fingerprint (empty user_id falls back to sub)', () => {
		const prev = jwt({ user_id: '', sub: 'a' });
		expect(switchesIdentity(prev, 'a', jwt({ user_id: '', sub: 'a', jti: '2' }))).toBe(false);
	});
});
