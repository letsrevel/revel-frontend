import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { TokenTimer, REFRESH_BUFFER_MS } from './auth-token-timer';

const NOW = Date.UTC(2026, 11, 20, 12, 0, 0);

function jwt(expiresInMs: number, extra: Record<string, unknown> = {}): string {
	const exp = Math.floor((NOW + expiresInMs) / 1000);
	return `h.${btoa(JSON.stringify({ user_id: 'u1', exp, ...extra }))}.s`;
}

// A cold load adopts the access cookie as it is (no rotation), so this timer is
// what renews it: it must fire before expiry, and at once when little is left.
describe('TokenTimer', () => {
	let refresh: ReturnType<typeof vi.fn<() => Promise<void>>>;
	let expire: ReturnType<typeof vi.fn<() => void>>;
	let timer: TokenTimer;

	beforeEach(() => {
		vi.useFakeTimers();
		vi.setSystemTime(NOW);
		refresh = vi.fn<() => Promise<void>>().mockResolvedValue(undefined);
		expire = vi.fn<() => void>();
		timer = new TokenTimer({ refresh, expire });
	});

	afterEach(() => {
		timer.clear();
		vi.useRealTimers();
	});

	it('refreshes 5 minutes before an adopted token expires', () => {
		timer.schedule(jwt(60 * 60 * 1000));

		vi.advanceTimersByTime(60 * 60 * 1000 - REFRESH_BUFFER_MS - 1000);
		expect(refresh).not.toHaveBeenCalled();
		vi.advanceTimersByTime(1000);
		expect(refresh).toHaveBeenCalledTimes(1);
	});

	it('refreshes at once when less than 5 minutes are left', () => {
		timer.schedule(jwt(2 * 60 * 1000));

		expect(refresh).toHaveBeenCalledTimes(1);
	});

	it('ends an impersonation session at expiry instead of refreshing', () => {
		timer.schedule(jwt(2 * 60 * 1000, { is_impersonated: true }));

		expect(refresh).not.toHaveBeenCalled();
		vi.advanceTimersByTime(2 * 60 * 1000);
		expect(expire).toHaveBeenCalledTimes(1);
		expect(refresh).not.toHaveBeenCalled();
	});
});
