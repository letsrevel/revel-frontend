import { decodeToken } from './jwt';
import { getImpersonationInfo } from '$lib/utils/impersonation';

/** Refresh this long before the access token expires. */
export const REFRESH_BUFFER_MS = 5 * 60 * 1000;

export interface TokenTimerHooks {
	/** Renew the token (regular sessions). Failures are the store's to handle. */
	refresh: () => Promise<void>;
	/** End the session (impersonation sessions cannot be extended). */
	expire: () => void;
}

/**
 * The auth store's access-token expiry timer. A regular session refreshes
 * 5 minutes before the token expires (at once when less is left). An
 * impersonation session is intentionally limited: it ends at expiry instead.
 * Always call `schedule` after setting a new token, or the refresh chain stops.
 */
export class TokenTimer {
	private timer: ReturnType<typeof setTimeout> | null = null;

	constructor(private readonly hooks: TokenTimerHooks) {}

	schedule(token: string): void {
		this.clear();
		const decoded = decodeToken(token);
		if (!decoded || !decoded.exp) {
			console.warn('[AUTH STORE] Could not decode token expiration, skipping auto-refresh');
			return;
		}
		const untilExpiry = decoded.exp * 1000 - Date.now();

		if (getImpersonationInfo(token).isImpersonated) {
			if (untilExpiry <= 0) {
				this.hooks.expire();
				return;
			}
			this.timer = setTimeout(() => this.hooks.expire(), untilExpiry);
			return;
		}

		const untilRefresh = untilExpiry - REFRESH_BUFFER_MS;
		if (untilRefresh <= 0) {
			this.refresh('Immediate auto-refresh failed:');
			return;
		}
		this.timer = setTimeout(() => this.refresh('Auto-refresh failed:'), untilRefresh);
	}

	clear(): void {
		if (this.timer) clearTimeout(this.timer);
		this.timer = null;
	}

	private refresh(label: string): void {
		// No reschedule on failure: the store retries or ends the session itself.
		this.hooks.refresh().catch((err) => console.error(`[AUTH STORE] ${label}`, err));
	}
}
