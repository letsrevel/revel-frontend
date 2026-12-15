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
import { decodeToken } from './jwt';
import { clearGuestHoldToken } from '$lib/utils/guest-hold';
import { hasAnonymousHolds, releaseAnonymousHolds } from '$lib/utils/seat-holds';
import { AuthFetchError, hydrationRetryDelay, isTransientAuthError } from './auth-transient';
import {
	RefreshRetry,
	fetchRefreshedAccessToken,
	isTransientRefreshError,
	tokenNeedsRefresh
} from './auth-refresh-retry';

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
	private _tokenExpiryTimer: ReturnType<typeof setTimeout> | null = null;
	// Retries a transiently failed refresh, and refreshes on wake (#1496). A retry that
	// completes a cold bootstrap releases anonymous seat holds, as the layout's would.
	private _refreshRetry = new RefreshRetry({
		refresh: async () => {
			const recovering = !this._accessToken;
			await this.refreshAccessToken();
			if (recovering && this._accessToken && hasAnonymousHolds()) void releaseAnonymousHolds();
		},
		shouldRefreshOnWake: () =>
			!this._isLoggingOut &&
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
	// Shared promise to prevent concurrent refresh attempts
	private _refreshPromise: Promise<void> | null = null;
	// True only while `logout()` is running. Used by `_performRefresh` to
	// discard an in-flight refresh result if the user explicitly logged out
	// mid-refresh. Previously we used `!_accessToken` for this check, but that
	// gave a false positive during cold-hydration bootstrap (where the store
	// is intentionally empty until the bootstrap refresh completes).
	private _isLoggingOut = false;
	// Bootstrap gate: while the post-load token bootstrap is pending, API
	// requests must NOT go out without an Authorization header (they would
	// surface "Unauthorized" errors / empty states to a logged-in user). The
	// root layout arms this gate synchronously during hydration when the
	// server session exists but the in-memory store is still empty; it settles
	// as soon as a token lands (`setAccessToken`) or the session is truly gone
	// (`logout`). See waitForAuthReady().
	private _bootstrapGate: { promise: Promise<void>; resolve: () => void } | null = null;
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

	/**
	 * Check if the current session is impersonated
	 */
	/** A transiently failed refresh is queued for retry (#1496). */
	get refreshRetryPending(): boolean {
		return this._refreshRetry.pending;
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
		if (this._bootstrapGate) return;
		let resolve!: () => void;
		const promise = new Promise<void>((r) => {
			resolve = r;
		});
		this._bootstrapGate = { promise, resolve };
	}

	private settleBootstrapGate(): void {
		this._bootstrapGate?.resolve();
		this._bootstrapGate = null;
	}

	/**
	 * Resolve when it is safe to send an authenticated API request: either no
	 * bootstrap is pending (guest, or token already in memory) or the pending
	 * bootstrap settled. Bounded so a stalled bootstrap request can never hang
	 * the entire API layer — after the cap, requests proceed and surface their
	 * real 401s.
	 */
	async waitForAuthReady(): Promise<void> {
		const gate = this._bootstrapGate;
		if (!gate) return;
		let timeoutId: ReturnType<typeof setTimeout> | undefined = undefined;
		await Promise.race([
			gate.promise,
			new Promise<void>((r) => {
				timeoutId = setTimeout(r, 15_000);
			})
		]);
		clearTimeout(timeoutId);
	}

	/** Logout guard: start no new refresh, then resolve once the gate and any in-flight
	 * refresh settled, so a late Set-Cookie cannot undo the logout. Max 15 s, no reject. */
	async waitForAuthSettled(): Promise<void> {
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
		this._isLoggingOut = false;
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
		this._isLoggingOut = false;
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
		if (this.isImpersonated) {
			throw new Error('Impersonation sessions cannot be refreshed');
		}

		if (this._refreshPromise) {
			return this._refreshPromise;
		}

		this._refreshPromise = this._performRefresh();

		try {
			await this._refreshPromise;
		} finally {
			this._refreshPromise = null;
		}
	}

	private async _performRefresh(): Promise<void> {
		const gen = this._sessionGen;
		try {
			// POST /api/auth/refresh (the refresh token is an httpOnly cookie):
			// cross-tab lock, race heal, dead-cookie clear (auth-refresh.ts, #950).
			const access = await fetchRefreshedAccessToken();

			// Logout or a session swap wins a race with an in-flight refresh.
			// (`!_accessToken` is not the check: a cold bootstrap starts empty.)
			if (this._isLoggingOut || gen !== this._sessionGen) return;

			this._refreshRetry.cancel();
			this.setAccessToken(access); // also schedules the next refresh

			// Fetch only the user data/permissions we lack. A transient failure here
			// (429, 5xx, network) keeps the session and retries (#1207).
			await this.hydrate();
		} catch (error) {
			if (gen !== this._sessionGen) throw error; // stale: the new session decides
			// No network, 429 or 5xx says nothing about the session: keep it and
			// retry (#1496). Only a definitive failure (401, no token) ends it.
			if (isTransientRefreshError(error) && !this._isLoggingOut) {
				console.warn('[AUTH STORE] Token refresh failed, will retry:', error);
				this._refreshRetry.schedule();
				// Cold bootstrap: release gated requests; "loading" lasts one retry only.
				if (!this._accessToken) this.settleBootstrapGate();
				if (!this._refreshRetry.firstRetryPending && this._bootstrapState === 'pending')
					this._bootstrapState = 'settled';
				throw error;
			}
			console.error('[AUTH STORE] Token refresh failed:', error);
			this.logout();
			throw error;
		}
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
		this._accessToken = token;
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
	 * This is the bootstrap path for IMPERSONATION sessions: they carry an
	 * access cookie but NO refresh cookie, so `refreshAccessToken()` 401s for
	 * them. Unlike refresh, this adopts the existing token without minting a
	 * new one. `setAccessToken` handles impersonation-aware scheduling (it
	 * schedules a logout at expiry rather than a refresh).
	 */
	async loadSessionToken(): Promise<void> {
		try {
			const response = await fetch('/api/auth/session-token', {
				method: 'GET',
				credentials: 'include'
			});

			if (!response.ok) {
				throw new Error(`Session token bootstrap failed: ${response.status}`);
			}

			const data = await response.json();
			if (!data?.access) {
				throw new Error('No access token returned from session-token endpoint');
			}

			// Respect a logout that happened while this fetch was in flight.
			if (this._isLoggingOut) {
				return;
			}

			this.setAccessToken(data.access);
		} catch (error) {
			// No token is coming from this bootstrap — release gated requests
			// (unlike refresh failures, this path does not force a logout).
			this.settleBootstrapGate();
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

	/**
	 * Schedule automatic token refresh before expiration
	 *
	 * Refreshes 5 minutes before the token expires to provide buffer time.
	 * This is a proactive measure to prevent 401 errors.
	 *
	 * IMPORTANT: Always call this after setting/updating the access token
	 * to ensure the refresh chain continues.
	 *
	 * IMPERSONATION: For impersonated sessions, we schedule a logout
	 * instead of a refresh. Impersonation sessions cannot be extended.
	 */
	private scheduleTokenRefresh(token: string): void {
		// Clear any existing timer
		if (this._tokenExpiryTimer) {
			clearTimeout(this._tokenExpiryTimer);
			this._tokenExpiryTimer = null;
		}

		// Decode token to get expiration
		const decoded = decodeToken(token);
		if (!decoded || !decoded.exp) {
			console.warn('[AUTH STORE] Could not decode token expiration, skipping auto-refresh');
			return;
		}

		// Calculate time until expiration
		const expiresAt = decoded.exp * 1000; // Convert to milliseconds
		const now = Date.now();

		const impersonationInfo = getImpersonationInfo(token);
		if (impersonationInfo.isImpersonated) {
			// For impersonation sessions: schedule logout when token expires
			// Do NOT attempt to refresh - impersonation sessions are intentionally limited
			const timeUntilExpiry = expiresAt - now;

			if (timeUntilExpiry <= 0) {
				this.logout();
				return;
			}

			this._tokenExpiryTimer = setTimeout(() => {
				this.logout();
			}, timeUntilExpiry);
			return;
		}

		// Regular session: schedule refresh 5 minutes before expiration
		const refreshBuffer = 5 * 60 * 1000; // 5 minutes in milliseconds
		const timeUntilRefresh = expiresAt - now - refreshBuffer;

		// If token expires in less than 5 minutes, refresh immediately
		if (timeUntilRefresh <= 0) {
			this.refreshAccessToken().catch((err) => {
				console.error('[AUTH STORE] Immediate auto-refresh failed:', err);
				// Don't try to schedule again on failure
			});
			return;
		}

		// Schedule the refresh
		this._tokenExpiryTimer = setTimeout(() => {
			this.refreshAccessToken().catch((err) => {
				console.error('[AUTH STORE] Auto-refresh failed:', err);
				// Don't try to schedule again on failure - logout will be called
			});
		}, timeUntilRefresh);
	}

	/**
	 * Clean up timers when logging out
	 */
	private clearTokenRefreshTimer(): void {
		this._refreshRetry.cancel();
		if (this._tokenExpiryTimer) {
			clearTimeout(this._tokenExpiryTimer);
			this._tokenExpiryTimer = null;
		}
	}
}

// Export singleton instance
export const authStore = new AuthStore();
