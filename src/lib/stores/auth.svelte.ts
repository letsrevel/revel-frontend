import type { RevelUserSchema, OrganizationPermissionsSchema } from '$lib/types/auth';
import {
	authObtainToken,
	authObtainTokenWithOtp,
	accountMe,
	permissionMyPermissions
} from '$lib/api/client';
import { browser } from '$app/environment';
import { setLocale } from '$lib/paraglide/runtime.js';
import { SUPPORTED_LANGUAGES, type SupportedLanguage } from '$lib/schemas/profile';
import { getImpersonationInfo, type ImpersonationInfo } from '$lib/utils/impersonation';
import { clearGuestHoldToken } from '$lib/utils/guest-hold';
import { hasAnonymousHolds, releaseAnonymousHolds } from '$lib/utils/seat-holds';
import { AuthFetchError, hydrationRetryDelay, isTransientAuthError } from './auth-transient';
import {
	IdentitySwitchedError,
	RefreshBlockedError,
	RefreshRetry,
	fetchRefreshedAccessToken,
	isRefusedRefresh,
	switchesIdentity,
	tokenNeedsRefresh
} from './auth-refresh-retry';
import { BootstrapGate } from './auth-bootstrap-gate';
import { TokenTimer } from './auth-token-timer';

/** A renewed token is installed; `hydrated` settles once user data and permissions are loaded. */
export interface RenewResult {
	hydrated: Promise<void>;
}
const NOTHING_TO_HYDRATE: RenewResult = { hydrated: Promise.resolve() };

/**
 * Auth store using Svelte 5 Runes
 * Manages authentication state, tokens, and user permissions
 */
class AuthStore {
	// Private state using $state rune
	private _user = $state<RevelUserSchema | null>(null);
	private _accessToken = $state<string | null>(null);
	private _permissions = $state<OrganizationPermissionsSchema | null>(null);
	private _isLoading = $state<boolean>(false);
	private _tokenTimer = new TokenTimer({
		refresh: () => this.refreshAccessToken(),
		expire: () => void this.logout()
	});
	// Retries a transiently failed refresh, and refreshes on wake (#1496). A retry that
	// restores a session without a token (cold bootstrap) releases anonymous seat holds,
	// as the layout's would, and bumps `sessionRecoveries` so failed queries refetch.
	private _refreshRetry = new RefreshRetry({
		refresh: async () => {
			if (this._isLoggingOut || this._signingOut) return;
			const recovering = !this._accessToken;
			await this.refreshAccessToken();
			if (recovering && this._accessToken && hasAnonymousHolds()) void releaseAnonymousHolds();
		},
		shouldRefreshOnWake: () =>
			!this._isLoggingOut &&
			!this._signingOut &&
			!this.isImpersonated &&
			!!this._accessToken &&
			tokenNeedsRefresh(this._accessToken)
	});
	// At most one pending retry of the user/permissions fetches (#1207).
	private _hydrationTimer: ReturnType<typeof setTimeout> | null = null;
	// Consecutive transient failures; drives the backoff ladder. Reset only by a
	// successful hydrate() or a session end, never by a new failure.
	private _hydrationAttempt = 0;
	// Single-flight: retry timer, refresh, initialize() and login share one fetch.
	private _hydratePromise: Promise<void> | null = null;
	// Session generation: bumped by logout(), resetForSwap() and every new login.
	// In-flight user/permission fetches capture it and drop their result (no
	// assignment, no retry, no logout) if it moved while they were awaiting, and
	// the single-flight promise is only shared within one generation.
	private _sessionGen = 0;
	private _hydrateGen = -1;
	// Single-flight renewal; settles when the token is installed, before hydration (#1501).
	private _refreshPromise: Promise<RenewResult> | null = null;
	// Set when sign-out begins (waitForAuthSettled): no new renewal starts (#1500).
	private _signingOut = false;
	// The refresh endpoint refused the session (#1089): (auth) pages send the user to login.
	private _sessionRefused = $state(false);
	// Bumped when any refresh restores a session that had no token after a failed
	// refresh (#1500): requests went out without a token meanwhile.
	private _sessionRecoveries = $state(0);
	private _coldRefreshFailed = false;
	private _identitySwitches = $state(0); // a refresh returned another identity
	// True only while `logout()` is running. Used by `_performRefresh` to
	// discard an in-flight refresh result if the user explicitly logged out
	// mid-refresh. Previously we used `!_accessToken` for this check, but that
	// gave a false positive during cold-hydration bootstrap (where the store
	// is intentionally empty until the bootstrap refresh completes).
	private _isLoggingOut = false;
	// Bootstrap gate (see auth-bootstrap-gate.ts): settles when a token lands
	// (`setAccessToken`) or the session is truly gone (`logout`).
	private _bootstrapGate = new BootstrapGate();
	// Reactive lifecycle of the root layout's token bootstrap: 'idle' (not
	// started), 'pending' (in flight), 'settled' (done, with or without a token).
	// The gate above is not reactive and settles on logout too.
	private _bootstrapState = $state<'idle' | 'pending' | 'settled'>('idle');

	// Public computed state using $derived
	get user() {
		return this._user;
	}

	get accessToken() {
		return this._accessToken;
	}

	get permissions() {
		return this._permissions;
	}

	get isAuthenticated() {
		// Check if we have an access token
		// Don't require user to be fetched - this makes the UI update immediately after login
		// The user will be fetched asynchronously by initialize()
		return this._accessToken !== null;
	}

	/** Bumped by login, logout and session swaps, never by a refresh: one value per session. */
	get sessionGeneration(): number {
		return this._sessionGen;
	}

	/** A token is in memory or a refresh retry is ahead: the session is not over. */
	get sessionAlive(): boolean {
		return !!this._accessToken || this._refreshRetry.pending || this._refreshRetry.stalled;
	}

	/** The refresh endpoint refused this browser's session (#1089). */
	get sessionRefused(): boolean {
		return this._sessionRefused;
	}

	/** Count of sessions restored, by any refresh, after a refresh without a token had failed (#1500). */
	get sessionRecoveries(): number {
		return this._sessionRecoveries;
	}

	/** Refreshes that returned another identity (a sign-in in another tab). */
	get identitySwitches(): number {
		return this._identitySwitches;
	}

	/** Renew if retries stalled (#1500); true while a renewal runs, started here or already (#1514). */
	resumeStalledRefresh(): boolean {
		return !!this._refreshPromise || this._refreshRetry.resume();
	}

	get bootstrapState(): 'idle' | 'pending' | 'settled' {
		return this._bootstrapState;
	}

	/** Root layout bootstrap state; a cold bootstrap's first retry keeps 'pending' (#1496). */
	setBootstrapState(state: 'idle' | 'pending' | 'settled'): void {
		const retrying = !this._accessToken && this._refreshRetry.firstRetryPending;
		this._bootstrapState = state === 'settled' && retrying ? 'pending' : state;
	}

	get isLoading() {
		return this._isLoading;
	}

	/**
	 * Get impersonation info from the current access token
	 * Returns information about whether this is an impersonated session
	 */
	get impersonationInfo(): ImpersonationInfo {
		return getImpersonationInfo(this._accessToken);
	}

	/** A transiently failed refresh is queued for retry (#1496). */
	get refreshRetryPending(): boolean {
		return this._refreshRetry.pending;
	}

	/** Automatic retries stopped after repeated server errors; the session is kept (#1500). */
	get refreshStalled(): boolean {
		return this._refreshRetry.stalled;
	}

	get isImpersonated(): boolean {
		return this.impersonationInfo.isImpersonated;
	}

	/**
	 * Arm the bootstrap gate: subsequent API requests wait (via
	 * `waitForAuthReady`) until a token lands or the session is cleared.
	 * Re-armable (used again on server-side session swaps); a no-op while a
	 * gate is already pending. Must be called SYNCHRONOUSLY before components
	 * whose queries/mutations need the token are initialized — the root
	 * layout's component-init script does this (children init after it).
	 */
	markBootstrapPending(): void {
		this._bootstrapGate.arm();
	}

	private settleBootstrapGate(): void {
		this._bootstrapGate.settle();
	}

	/**
	 * Resolve when it is safe to send an authenticated API request: either no
	 * bootstrap is pending (guest, or token already in memory) or the pending
	 * bootstrap settled. Bounded so a stalled bootstrap request can never hang
	 * the entire API layer — after the cap, requests proceed and surface their
	 * real 401s.
	 */
	waitForAuthReady(): Promise<void> {
		return this._bootstrapGate.wait();
	}

	/** Logout guard: start no new refresh (timer, retry, wake, 401: #1500), then resolve once
	 * the gate and any in-flight refresh settled, so a late Set-Cookie cannot undo the
	 * logout. Max 15 s, no reject. */
	async waitForAuthSettled(): Promise<void> {
		this._signingOut = true;
		this.clearTokenRefreshTimer();
		let timeoutId: ReturnType<typeof setTimeout> | undefined = undefined;
		const settle = this.waitForAuthReady().then(() => this._refreshPromise?.catch(() => undefined));
		await Promise.race([
			settle,
			new Promise<void>((r) => {
				timeoutId = setTimeout(r, 15_000);
			})
		]);
		clearTimeout(timeoutId);
		// Set after the wait, or a bootstrap refresh landing meanwhile would be dropped and
		// never open the gate. Blocks retries and wake refreshes; login() resets it.
		this._isLoggingOut = true;
		this.clearTokenRefreshTimer(); // a refresh that failed during the wait may have queued one
	}

	/**
	 * Initialize auth state (called on app startup)
	 * If access token exists in memory, fetch user data
	 * Note: This is idempotent - safe to call multiple times
	 */
	async initialize(): Promise<void> {
		if (!this._accessToken) {
			return;
		}

		// If we already have user data, skip fetching (idempotent)
		if (this._user && this._permissions) {
			return;
		}

		this._isLoading = true;
		try {
			await this.hydrate();
		} catch {
			// hydrate() already absorbed transient failures (#1207); what reaches
			// here (401, ...) means the session is gone.
			this.logout();
		} finally {
			this._isLoading = false;
		}
	}

	/**
	 * Login with email and password
	 */
	async login(username: string, password: string): Promise<void> {
		// Intentional new session — clear any lingering logout guard from an
		// earlier logout() in this same SPA session.
		this._isLoggingOut = this._signingOut = false;
		this._isLoading = true;
		try {
			const { data, error } = await authObtainToken({
				body: {
					username,
					password
				}
			});

			if (error) {
				throw new Error('Login failed');
			}

			if (!data) {
				throw new Error('No data returned from login');
			}

			// Check if 2FA is required
			if ('type' in data && data.type === 'otp') {
				// Return temp token - caller will handle 2FA flow
				throw new Error('2FA_REQUIRED');
			}

			// Type narrow to TokenObtainPairOutputSchema
			if (!('access' in data)) {
				throw new Error('Invalid response: no access token');
			}

			// Store access token in memory (as a brand-new session)
			this.beginSession();
			this._accessToken = data.access;
			this.dropGuestHoldTokenUnlessReleasing();

			// Fetch user data and permissions
			// A transient failure here keeps the login (retried in the background).
			await this.hydrate();
		} finally {
			this._isLoading = false;
		}
	}

	/** Start a fresh session: invalidate the previous one's in-flight work (fetches,
	 * retry timers incl. the refresh retry, single-flight promise) and its identity. */
	private beginSession(): void {
		this._sessionGen++;
		this._refreshRetry.cancel();
		this.clearHydrationTimer();
		this._hydratePromise = null;
		this._user = null;
		this._permissions = null;
	}

	/**
	 * A guest-hold token (#1072) is meaningless once signed in. If anonymous
	 * holds are still recorded, `releaseAnonymousHolds()` (which runs right
	 * after sign-in and needs the token to release them) clears it instead.
	 */
	private dropGuestHoldTokenUnlessReleasing(): void {
		if (!hasAnonymousHolds()) clearGuestHoldToken();
	}

	/**
	 * Complete 2FA login with OTP code
	 */
	async loginWithOTP(tempToken: string, otpCode: string): Promise<void> {
		// Intentional new session — clear any lingering logout guard.
		this._isLoggingOut = this._signingOut = false;
		this._isLoading = true;
		try {
			const { data, error } = await authObtainTokenWithOtp({
				body: {
					token: tempToken,
					otp: otpCode
				}
			});

			if (error || !data) {
				throw new Error('OTP verification failed');
			}

			// Store access token in memory (as a brand-new session)
			this.beginSession();
			this._accessToken = data.access;
			this.dropGuestHoldTokenUnlessReleasing();

			// Fetch user data and permissions
			await this.hydrate();
		} finally {
			this._isLoading = false;
		}
	}

	/**
	 * Logout and clear all auth state
	 */
	async logout(): Promise<void> {
		// Mark logout in progress so any concurrent refresh discards its
		// result instead of resurrecting the session.
		this._isLoggingOut = true;

		// Clear the token refresh timer and any pending hydration retry
		this.clearTokenRefreshTimer();
		this.clearHydrationTimer();
		this._hydratePromise = null;
		this._sessionGen++;

		// Clear any in-progress refresh
		this._refreshPromise = null;

		// Clear in-memory state
		this._user = null;
		this._accessToken = null;
		this._permissions = null;
		clearGuestHoldToken();

		// Release any request waiting on the bootstrap gate: the session is
		// gone, so gated requests should proceed and surface their real 401s.
		this.settleBootstrapGate();
		this._bootstrapState = 'settled'; // finished, without a token

		// The refresh cookie is cleared server-side. Do NOT reset `_isLoggingOut`
		// here: an in-flight refresh resolves after this returns and
		// _performRefresh() must still see it, or it resurrects the session. It
		// stays set until login()/loginWithOTP() clears it.
	}

	/**
	 * Refresh the access token using the refresh token cookie
	 *
	 * IMPORTANT: This calls our server-side endpoint which handles rotating
	 * refresh tokens. Each refresh returns a NEW access and refresh token,
	 * and the old refresh token is blacklisted.
	 *
	 * RACE CONDITION PROTECTION:
	 * This method uses a shared promise to ensure only ONE refresh happens at a time,
	 * even if called from multiple sources (proactive timer + reactive interceptor).
	 * Concurrent calls will wait for the in-flight refresh to complete.
	 *
	 * IMPERSONATION: Refresh is disabled for impersonated sessions.
	 * Impersonation sessions are intentionally limited to 15 minutes
	 * and cannot be extended.
	 */
	async refreshAccessToken(): Promise<void> {
		const { hydrated } = await this.renewAccessToken();
		await hydrated;
	}

	/**
	 * The token half of `refreshAccessToken`, single-flight: settles once the new
	 * token is installed, and hydration (user data, permissions) runs after it
	 * (#1501). The 401 interceptor awaits only this: hydration's own requests go
	 * through that interceptor, so waiting for hydration there could wait forever.
	 */
	renewAccessToken(): Promise<RenewResult> {
		if (this.isImpersonated) {
			return Promise.reject(new Error('Impersonation sessions cannot be refreshed'));
		}
		if (this._refreshPromise) return this._refreshPromise;
		if (this._signingOut) {
			this.settleBootstrapGate(); // no token is coming: never hold requests on it
			return Promise.reject(new RefreshBlockedError());
		}
		const run: Promise<RenewResult> = this._performRefresh().finally(() => {
			if (this._refreshPromise === run) this._refreshPromise = null;
		});
		this._refreshPromise = run;
		return run;
	}

	private async _performRefresh(): Promise<RenewResult> {
		const gen = this._sessionGen;
		try {
			// POST /api/auth/refresh (the refresh token is an httpOnly cookie):
			// cross-tab lock, race heal, dead-cookie clear (auth-refresh.ts, #950).
			const access = await fetchRefreshedAccessToken();

			// Logout or a session swap wins a race with an in-flight refresh.
			// (`!_accessToken` is not the check: a cold bootstrap starts empty.)
			if (this._isLoggingOut || gen !== this._sessionGen) return NOTHING_TO_HYDRATE;

			// A sign-in in another tab (see switchesIdentity): this document never runs as
			// that identity. End the session here, latch it; the layout reloads.
			if (switchesIdentity(this._accessToken, this._user?.id, access)) {
				this.logout();
				this._signingOut = true; // no renewal until a full load
				this._identitySwitches++;
				throw new IdentitySwitchedError(); // the generation moved: the catch rethrows
			}
			this.setAccessToken(access); // also schedules the next refresh
		} catch (error) {
			if (gen !== this._sessionGen) throw error; // stale: the new session decides
			// No network, 429 or 5xx says nothing about the session: keep it and
			// retry (#1496; a repeating non-capacity 5xx stops retrying, #1500).
			// Only a definitive failure (401, no token) ends it.
			if (!this._isLoggingOut && this._refreshRetry.handleFailure(error)) {
				console.warn('[AUTH STORE] Token refresh failed, will retry:', error);
				// Cold bootstrap: release gated requests; "loading" lasts one retry only.
				if (!this._accessToken) this.settleBootstrapGate();
				this._coldRefreshFailed ||= !this._accessToken;
				if (!this._refreshRetry.firstRetryPending && this._bootstrapState === 'pending')
					this._bootstrapState = 'settled';
				throw error;
			}
			console.error('[AUTH STORE] Token refresh failed:', error);
			const refused = !this._isLoggingOut && isRefusedRefresh(error);
			this.logout();
			this._sessionRefused = refused;
			throw error;
		}
		// Fetch only the user data/permissions we lack. A transient failure here
		// (429, 5xx, network) keeps the session and retries (#1207). A definitive
		// one ends it even when no caller awaits `hydrated` (the 401 interceptor).
		const hydrated = this.hydrate().catch((error: unknown) => {
			if (gen === this._sessionGen && !this._isLoggingOut) this.logout();
			throw error;
		});
		hydrated.catch(() => undefined);
		return { hydrated };
	}

	/**
	 * Fetch whichever of user / permissions we don't have yet. Single-flight.
	 * Resolves on success AND on a transient failure (429, 5xx, network), which
	 * keeps the session and schedules a retry (#1207); rejects only for a
	 * definitive failure (e.g. 401) so the caller can end the session.
	 */
	private hydrate(): Promise<void> {
		const gen = this._sessionGen;
		if (this._hydratePromise && this._hydrateGen === gen) return this._hydratePromise;
		const run: Promise<void> = (async () => {
			try {
				if (!this._user) await this.fetchUserData(gen);
				if (gen !== this._sessionGen) return;
				if (!this._permissions) await this.fetchPermissions(gen);
				if (gen !== this._sessionGen) return;
				this._hydrationAttempt = 0;
			} catch (error) {
				// The session changed while we were awaiting: this result is stale.
				if (gen !== this._sessionGen) return;
				if (!this.deferHydration(error)) throw error;
			}
		})().finally(() => {
			if (this._hydratePromise === run) this._hydratePromise = null;
		});
		this._hydratePromise = run;
		this._hydrateGen = gen;
		return run;
	}

	/**
	 * True when the failure is transient (or the store is logging out) and must
	 * NOT end the session; schedules the next retry on the ladder. Retries go on
	 * indefinitely (at the max delay once the ladder tops out) while the session
	 * lives; logout()/resetForSwap() cancel them.
	 */
	private deferHydration(error: unknown): boolean {
		if (this._isLoggingOut) return true;
		if (!isTransientAuthError(error)) return false;
		console.warn('[AUTH STORE] Transient failure loading user data, will retry:', error);
		const retryAfterMs = error instanceof AuthFetchError ? error.retryAfterMs : undefined;
		this.clearHydrationTimer(true); // never stack: one pending retry at a time
		this._hydrationTimer = setTimeout(
			() => void this.runHydrationRetry(),
			hydrationRetryDelay(this._hydrationAttempt, retryAfterMs)
		);
		this._hydrationAttempt++;
		return true;
	}

	private async runHydrationRetry(): Promise<void> {
		this._hydrationTimer = null;
		if (this._isLoggingOut || !this._accessToken) return;
		try {
			await this.hydrate();
		} catch {
			if (!this._isLoggingOut) this.logout();
		}
	}

	private clearHydrationTimer(keepAttempt = false): void {
		if (!keepAttempt) this._hydrationAttempt = 0;
		if (this._hydrationTimer) {
			clearTimeout(this._hydrationTimer);
			this._hydrationTimer = null;
		}
	}

	/**
	 * Fetch current user data
	 */
	private async fetchUserData(gen: number): Promise<void> {
		try {
			const { data, error, response } = await accountMe({
				headers: this.getAuthHeaders()
			});

			if (error || !data) {
				throw new AuthFetchError('Failed to fetch user data', response, error);
			}

			// Session changed mid-flight (logout / swap / new login): drop it.
			if (gen !== this._sessionGen) return;
			this._user = data;

			// Set user's preferred language if available. Browser only: on the server
			// setLocale() would write Paraglide's process-global locale and leak this
			// user's language into concurrent requests (the server locale is
			// request-scoped, see $lib/server/request-locale).
			if (
				browser &&
				data.language &&
				(SUPPORTED_LANGUAGES as readonly string[]).includes(data.language)
			) {
				setLocale(data.language as SupportedLanguage);
			}
		} catch (err) {
			// Check if this is a network error (likely ad blocker)
			const cause = err instanceof AuthFetchError ? err.cause : err;
			if (cause instanceof TypeError && cause.message === 'Failed to fetch') {
				const { API_BASE_URL_DISPLAY } = await import('$lib/config/api');
				console.error(
					`⚠️  API request blocked! Please disable your ad blocker for ${API_BASE_URL_DISPLAY}`
				);
				console.error('   Common culprits: uBlock Origin, Privacy Badger, Brave Shields');
			}
			throw err;
		}
	}

	/**
	 * Fetch user permissions
	 */
	private async fetchPermissions(gen: number): Promise<void> {
		const { data, error, response } = await permissionMyPermissions({
			headers: this.getAuthHeaders()
		});

		if (error || !data) {
			console.error('[AUTH STORE] Failed to fetch permissions:', error);
			throw new AuthFetchError('Failed to fetch permissions', response, error);
		}

		if (gen !== this._sessionGen) return;
		this._permissions = data;
	}

	/**
	 * Get authorization headers for API requests
	 */
	getAuthHeaders(): HeadersInit {
		if (!this._accessToken) {
			return {};
		}
		return {
			Authorization: `Bearer ${this._accessToken}`
		};
	}

	/**
	 * Update user data (used after profile edits to keep navbar in sync)
	 */
	setUser(user: RevelUserSchema): void {
		this._user = user;
	}

	/**
	 * Update access token (used by interceptor after refresh)
	 */
	setAccessToken(token: string): void {
		// Any token (refresh or adopt) ends the retry ladder; after a failed cold
		// refresh it is also a recovery.
		this._refreshRetry.cancel();
		if (this._coldRefreshFailed && !this._accessToken) this._sessionRecoveries++;
		this._coldRefreshFailed = false;
		this._accessToken = token;
		this._sessionRefused = false;
		if (this._bootstrapState === 'pending') this._bootstrapState = 'settled';
		// Release gated requests now, not after user/permissions load: those
		// fetches use the API client themselves and would deadlock on the gate.
		this.settleBootstrapGate();
		this.scheduleTokenRefresh(token);
	}

	/**
	 * Bootstrap the in-memory access token from the httpOnly `access_token`
	 * cookie via `/api/auth/session-token`.
	 *
	 * The root layout uses it whenever the access cookie is valid: unlike
	 * refresh, it adopts the existing token without minting a new one, so a
	 * cold load does not rotate the refresh token. A `renewable` (regular)
	 * session also needs the refresh cookie, else this fails and the caller
	 * falls back to a refresh (gated requests stay held for it). Impersonation
	 * (access cookie, NO refresh cookie) is not renewable: it ends at expiry.
	 */
	async loadSessionToken({ renewable = false } = {}): Promise<void> {
		const gen = this._sessionGen;
		try {
			const response = await fetch(`/api/auth/session-token${renewable ? '?renewable=1' : ''}`, {
				method: 'GET',
				credentials: 'include'
			});

			if (!response.ok) throw new Error(`Session token bootstrap failed: ${response.status}`);

			const data = await response.json();
			if (!data?.access) {
				throw new Error('No access token returned from session-token endpoint');
			}

			// A logout or swap landed during the fetch: the newer session decides.
			if (this._isLoggingOut || gen !== this._sessionGen) return;

			this.setAccessToken(data.access);
		} catch (error) {
			// No token from here (no forced logout): release gated requests, unless
			// the caller falls back to a refresh (renewable), which settles the gate.
			if (!renewable) this.settleBootstrapGate();
			throw error;
		}
	}

	/**
	 * Clear the in-memory identity for a server-side session SWAP (impersonation
	 * start/stop, login-as-different-user) so the layout can immediately
	 * re-bootstrap the new identity.
	 *
	 * Unlike `logout()`, this does NOT set `_isLoggingOut` — that flag would
	 * block the very bootstrap (`refreshAccessToken`/`loadSessionToken`) that
	 * runs right after a swap. The server cookies are not touched here; they
	 * already reflect the new identity.
	 */
	resetForSwap(): void {
		this.clearTokenRefreshTimer();
		this.clearHydrationTimer();
		this._hydratePromise = null;
		this._sessionGen++;
		this._refreshPromise = null;
		this._user = null;
		this._accessToken = null;
		this._permissions = null;
		this._bootstrapState = 'idle';
		// API requests must wait again until the new identity's token lands.
		this.markBootstrapPending();
	}

	/** Refresh before expiry; impersonation sessions end at expiry (auth-token-timer.ts). */
	private scheduleTokenRefresh(token: string): void {
		this._tokenTimer.schedule(token);
	}

	/**
	 * Clean up timers when logging out
	 */
	private clearTokenRefreshTimer(): void {
		this._refreshRetry.cancel();
		this._tokenTimer.clear();
	}
}

// Export singleton instance
export const authStore = new AuthStore();
