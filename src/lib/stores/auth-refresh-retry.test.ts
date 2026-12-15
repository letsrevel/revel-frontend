import { describe, it, expect } from 'vitest';
import { RefreshNetworkError, RefreshResponseError, isFetchBlocked } from './auth-refresh-retry';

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
