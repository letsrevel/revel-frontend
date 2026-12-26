<script lang="ts">
	import '../app.css';
	import { onMount } from 'svelte';
	import { browser } from '$app/environment';
	import { afterNavigate, beforeNavigate, invalidateAll } from '$app/navigation';
	import { page } from '$app/state';
	import { ModeWatcher } from 'mode-watcher';
	import { QueryClient, QueryClientProvider } from '@tanstack/svelte-query';
	import { shouldRetry } from '$lib/api/query-retry';
	import { authStore } from '$lib/stores/auth.svelte';
	import { appStore } from '$lib/stores/app.svelte';
	import { Toaster } from 'svelte-sonner';
	import { dismissBannedWarnings } from '$lib/components/tickets/banned-holder-warning';
	import { createMutationOnError } from '$lib/api/mutation-error-handler';
	import { hasAnonymousHolds, releaseAnonymousHolds } from '$lib/utils/seat-holds';
	import { isFetchBlocked } from '$lib/stores/auth-refresh-retry';
	import { refreshMayHaveBeenLost } from '$lib/stores/auth-refresh';
	import { tokenFingerprint, tokenUserId } from '$lib/utils/identity-fingerprint';
	import SkipLink from '$lib/components/common/SkipLink.svelte';
	import DemoBanner from '$lib/components/common/DemoBanner.svelte';
	import ImpersonationBanner from '$lib/components/common/ImpersonationBanner.svelte';
	import OrgBrandStyle from '$lib/components/brand/OrgBrandStyle.svelte';
	import MaintenanceBanner from '$lib/components/common/MaintenanceBanner.svelte';
	import type { LayoutData } from './$types';
	import * as m from '$lib/paraglide/messages.js';

	interface Props {
		data: LayoutData;
		children: import('svelte').Snippet;
	}

	const { data, children }: Props = $props();

	// Arm the auth bootstrap gate SYNCHRONOUSLY, before child components (and
	// their queries/mutations) initialize: the $effect below that actually
	// starts the bootstrap runs only AFTER children mounted, so without this a
	// child's request would race the bootstrap and go out without an
	// Authorization header ("Unauthorized" errors / empty list states on cold
	// loads). The API client awaits authStore.waitForAuthReady() per request.
	if (
		browser &&
		!data.embed &&
		(data.auth.hasAccessToken || data.auth.hasRefreshToken) &&
		!authStore.accessToken
	) {
		authStore.markBootstrapPending();
	}

	const queryClient = new QueryClient({
		defaultOptions: {
			queries: {
				staleTime: 60 * 1000, // 1 minute
				// 401/403/404 fail fast (see shouldRetry); anything else retries up to twice.
				retry: shouldRetry,
				refetchOnWindowFocus: false // Prevent automatic refetches that could trigger auth loops
			},
			mutations: {
				// Global error handler for all mutations
				// Individual mutations can override this with their own onError
				onError: createMutationOnError(() => data.customDomains?.platformOrigin)
			}
		}
	});

	/**
	 * Sync auth state with the server.
	 *
	 * SECURITY: The server does NOT ship the access token in the SSR payload
	 * (would land in the page HTML and leak via view-source / proxies). Instead
	 * we observe the boolean flags `hasAccessToken` / `hasRefreshToken` and
	 * derive client state from them:
	 *
	 * - has access token, client store empty → call `/api/auth/refresh` to
	 *   mint a fresh access token into the in-memory store. Covers cold
	 *   hydration after login, after impersonation, and after any session
	 *   change on the server (since the new token's value isn't in the HTML,
	 *   the only way to learn it is to ask).
	 * - no access token, client store populated → logout cookies were cleared,
	 *   drop client state.
	 *
	 * The trade-off is one extra POST /api/auth/refresh on first paint per
	 * cold authenticated load. Token refresh after that is handled by the
	 * client-side auto-refresh timer and the 401 interceptor.
	 */
	let previousServerHasToken = $state<boolean | null>(null);
	let previousFingerprint = $state<string | null | undefined>(undefined);
	let initializationPromise = $state<Promise<void> | null>(null);
	// Incremented every time a bootstrap starts, and directly whenever the latch
	// is dropped without a new bootstrap (session swap, server session gone).
	// A stale in-flight promise sees it was superseded and bails out instead of
	// loading the previous identity's data or writing its lifecycle state.
	let bootstrapGeneration = 0;

	/**
	 * Bootstrap the in-memory access token from the server session, then load
	 * user data + permissions.
	 *
	 * - `adopt`: a valid access cookie exists, so take it as it is via
	 *   /api/auth/session-token. No refresh-token rotation on a cold load: a
	 *   rotation cut off by iOS suspending Safari blacklisted the old token
	 *   while the phone never stored the new one, which logged users out. The
	 *   store's timer still renews the token before it expires. If adopting
	 *   fails, a regular session falls back to a refresh; an impersonation
	 *   session cannot (it has no refresh cookie).
	 * - `refresh`: no access cookie, only the refresh cookie: mint a fresh token
	 *   via /api/auth/refresh.
	 */
	function bootstrapAuth(mode: 'adopt' | 'refresh', impersonated = false): void {
		if (initializationPromise) return;
		// A refresh whose response was lost moments ago: present the old token
		// inside the backend's grace window instead of adopting the access cookie.
		if (mode === 'adopt' && !impersonated && refreshMayHaveBeenLost()) mode = 'refresh';
		const generation = ++bootstrapGeneration;
		authStore.setBootstrapState('pending');
		const acquire =
			mode === 'refresh'
				? authStore.refreshAccessToken()
				: authStore.loadSessionToken({ renewable: !impersonated }).catch((err: unknown) => {
						// A swap or sign-out superseded this bootstrap: it decides now.
						if (impersonated || generation !== bootstrapGeneration) throw err;
						return authStore.refreshAccessToken();
					});
		initializationPromise = acquire
			.then(async () => {
				// A session swap may have superseded this bootstrap while the token
				// request was in flight — don't load a stale identity's data.
				if (generation !== bootstrapGeneration) return;
				await authStore.initialize();
				// Seat holds taken while anonymous are foreign to the authed identity
				// and would 409 the checkout — release them best-effort (the record is
				// only ever written while unauthenticated; the util swallows errors,
				// so this never blocks or fails the bootstrap).
				if (hasAnonymousHolds()) void releaseAnonymousHolds();
			})
			.catch((err) => {
				console.error('[ROOT LAYOUT] Auth bootstrap failed:', err);
				// Surface the most common cause (ad blocker eating the request).
				if (isFetchBlocked(err)) {
					import('$lib/config/api').then(({ API_BASE_URL_DISPLAY }) => {
						import('svelte-sonner').then(({ toast }) => {
							toast.error(m['rootLayout.apiBlocked'](), {
								description: m['rootLayout.apiBlockedDescription']({
									url: API_BASE_URL_DISPLAY
								}),
								duration: 10000
							});
						});
					});
				}
			})
			.finally(() => {
				// Only the current bootstrap clears the latch; a superseded one must
				// not release the latch now held by its replacement.
				if (generation === bootstrapGeneration) {
					initializationPromise = null;
					authStore.setBootstrapState('settled');
				}
			});
	}

	function swapSession(): void {
		authStore.resetForSwap();
		queryClient.clear();
		// Release the latch so the new identity can bootstrap (Case 1). A bootstrap
		// for the previous identity may still be in flight; its generation guard
		// makes it bail out when it resolves.
		bootstrapGeneration++;
		initializationPromise = null;
		if (data.auth.hasAccessToken && !authStore.accessToken) {
			bootstrapAuth('adopt', data.auth.impersonated);
		}
	}

	// #1519: the fingerprint of the token in memory, once computed. One object, so
	// token and fingerprint always belong together; a plain variable, never tracked.
	let checkedToken: { token: string; fingerprint: string | null } | null = null;
	let lastSeenToken: string | null = null; // the token the auth effect saw last

	function rememberTokenFingerprint(token: string): void {
		if (checkedToken?.token === token) return;
		tokenFingerprint(token)
			.then((fingerprint) => {
				if (authStore.accessToken === token) checkedToken = { token, fingerprint };
			})
			.catch(() => undefined); // not computable: the server identity change swaps
	}

	/** #1519: the token in memory already is the new server identity, and no other profile is loaded. */
	function tokenIsServerIdentity(serverFingerprint: string | null, token: string): boolean {
		const profile = authStore.user;
		return (
			!!serverFingerprint &&
			checkedToken?.token === token &&
			checkedToken.fingerprint === serverFingerprint &&
			(!profile || profile.id === tokenUserId(token))
		);
	}

	/**
	 * #1519: the server identity changed to the token already in memory, so the server
	 * session is kept (no reset, no renewal). But this document was rendered for the
	 * previous identity: query initial data, component state and form drafts still hold
	 * its data, and no cache operation reaches all of it (a query reset restores its
	 * first-render data). So drop the token from memory first (cookies untouched: an
	 * API call from a cancelled reload gets a 401, never runs as the new account; form
	 * actions read the cookie, see #1516), then load the page again. The cold load
	 * adopts the access cookie as it is.
	 */
	function keepSessionForServerIdentity(): void {
		void authStore.logout();
		reloadStaleDocument();
	}

	/** #1500: `null` -> fingerprint is a swap only when the in-memory token is someone else's. */
	async function swapUnlessSameIdentity(serverFingerprint: string, token: string): Promise<void> {
		const session = authStore.sessionGeneration;
		// Fail safe: a fingerprint that cannot be computed counts as another identity.
		const mine = await tokenFingerprint(token).catch(() => null);
		// A login, sign-out or swap landed meanwhile: the effect has decided again.
		if (session !== authStore.sessionGeneration || !authStore.accessToken) return;
		if (data.auth.fingerprint !== serverFingerprint) return;
		// A renewal replaced the token meanwhile: compare the identity it carries now.
		if (authStore.accessToken !== token) {
			return swapUnlessSameIdentity(serverFingerprint, authStore.accessToken);
		}
		// A renewal reads the shared refresh cookie, so after a sign-in in another tab
		// the token can already be the new identity while this tab's loaded profile is
		// still the old one: that is a swap too.
		const profile = authStore.user;
		if (mine !== serverFingerprint || (profile && profile.id !== tokenUserId(token))) {
			swapSession();
		}
	}

	// #1500: queries and server loads that ran while a cold load had no token run
	// again once a refresh restores the session.
	$effect(() => {
		if (authStore.sessionRecoveries === 0) return;
		void queryClient.invalidateQueries();
		void invalidateAll(); // server-loaded page data ran without the session too
	});

	// The token leaves memory only when the session ends or is swapped, never for a
	// renewal. A lasting staff warning names a person, so it ends with the session.
	$effect(() => {
		if (!authStore.accessToken) dismissBannedWarnings();
	});

	// Set once this document belongs to an identity that is no longer this tab's.
	let staleDocument = false;

	/**
	 * Everything in memory belongs to the previous identity: cached queries, the initial
	 * data they were seeded with, component state, mutations still in flight and their
	 * callbacks. Reload the document, as sign-out does, so the page starts clean.
	 * Clear first: a page with unsaved changes may cancel the unload. `replace` is a
	 * GET, so a document that came from a form POST is not submitted again. Without
	 * the fragment: a URL that differs only by its fragment would just scroll.
	 * If the user stays (an unsaved-changes prompt), say so: the tab holds no token
	 * then (the store ended the session, or the kept session dropped it, #1519).
	 */
	function reloadStaleDocument(): void {
		staleDocument = true;
		queryClient.getMutationCache().clear();
		queryClient.clear();
		const page = window.location.href.split('#')[0];
		import('svelte-sonner').then(({ toast }) => {
			toast.warning(m['memberInvite.sessionExpiredTitle'](), {
				description: m['eventEditor.staleKeepHint'](),
				duration: Infinity,
				action: {
					label: m['eventEditor.staleReload'](),
					onClick: () => window.location.replace(page)
				}
			});
		});
		window.location.replace(page);
	}

	// A refresh returned another identity (a sign-in in another tab): the store ended
	// the session here, and this document must not run on as the new identity.
	$effect(() => {
		if (authStore.identitySwitches === 0) return;
		reloadStaleDocument();
	});

	// Once this document is stale (an identity switch, or a kept session that changed
	// identity, #1519), a client-side navigation becomes a full load, so the next page
	// starts clean as the current account.
	beforeNavigate((navigation) => {
		const stale = staleDocument || authStore.identitySwitches > 0;
		if (!stale || !navigation.to || navigation.willUnload) return;
		navigation.cancel();
		window.location.assign(navigation.to.url.href);
	});

	// #1500: automatic refresh retries stopped after repeated server errors; a
	// navigation renews again (the session was kept).
	afterNavigate(() => authStore.resumeStalledRefresh());

	$effect(() => {
		// Embed documents render anonymously and (via `csr = false`) ship no
		// client bundle at all; this is belt-and-braces so the auth machinery
		// stays inert even if that page option is ever relaxed.
		if (data.embed) return;

		const hasServerAccessToken = data.auth.hasAccessToken;
		const hasRefreshToken = data.auth.hasRefreshToken;
		const fingerprint = data.auth.fingerprint;
		const impersonated = data.auth.impersonated;
		const currentAccessToken = authStore.accessToken;
		const tokenChanged = currentAccessToken !== lastSeenToken;
		lastSeenToken = currentAccessToken;

		// Re-run when the auth presence boolean OR the identity fingerprint
		// changes. The fingerprint catches a server-side session SWAP
		// (impersonation start/stop, login-as-different-user) where the boolean
		// stays `true` but the identity changed — the boolean-only guard used to
		// miss this and leave the stale identity in memory until a hard reload.
		const presenceChanged = hasServerAccessToken !== previousServerHasToken;
		const identityChanged = fingerprint !== previousFingerprint;
		if (!presenceChanged && !identityChanged) {
			// Only the token changed (a renewal, a retry): note whose it is, so a later
			// server identity change can be compared without a wait (#1519).
			if (currentAccessToken && tokenChanged) rememberTokenFingerprint(currentAccessToken);
			return;
		}

		const serverHadIdentity = previousFingerprint !== null;
		previousServerHasToken = hasServerAccessToken;
		previousFingerprint = fingerprint;

		// Session swap: server identity changed while we still hold a token for
		// the previous identity. Drop the stale in-memory identity (without the
		// logout guard, which would block the bootstrap below) so the new
		// identity is loaded fresh.
		if (hasServerAccessToken && currentAccessToken && identityChanged) {
			// No server identity before (an SSR without a usable access cookie) while
			// the browser recovered the session itself: the new fingerprint is
			// usually that same identity, so compare before treating it as a swap.
			// A server identity before: swap at once, unless the token in memory was
			// already checked to be the new identity (a retry installed it, #1519).
			if (serverHadIdentity && tokenIsServerIdentity(fingerprint, currentAccessToken)) {
				// The page loads again and adopts the access cookie: nothing to bootstrap here.
				keepSessionForServerIdentity();
				return;
			}
			if (serverHadIdentity) swapSession();
			else if (fingerprint) void swapUnlessSameIdentity(fingerprint, currentAccessToken);
		}

		// Case 1: Server is authenticated but the in-memory store is empty (cold
		// hydration, login, impersonation, or just-reset swap). Bootstrap the
		// token. Note: read authStore.accessToken fresh here — resetForSwap()
		// above may have just cleared it.
		if (hasServerAccessToken && !authStore.accessToken) {
			bootstrapAuth('adopt', impersonated);
		}
		// Case 2: Server has no access token, but client store still has one
		// (logout, or session cleared server-side). With the refresh cookie still
		// there (an SSR refresh that failed during a backend blip), let a refresh
		// decide (#1496): a transient failure keeps the session, a rejection logs out.
		else if (!hasServerAccessToken && currentAccessToken) {
			const dropSession = () => {
				queryClient.clear();
				// Drop the latch and invalidate any in-flight bootstrap so its
				// `.finally` cannot write 'settled' over the logged-out state.
				bootstrapGeneration++;
				initializationPromise = null;
			};
			// Impersonation sessions cannot be refreshed: they always log out here.
			if (hasRefreshToken && !authStore.isImpersonated) {
				authStore.refreshAccessToken().catch(() => {
					if (!authStore.accessToken) dropSession();
				});
			} else {
				authStore.logout();
				dropSession();
			}
		}
		// Case 3: Access token cookie expired but refresh token is still valid
		// (e.g. "Remember Me" user returning after the 1-hour access window).
		// Impersonation never lands here (it has no refresh cookie), so refresh
		// is correct.
		else if (!hasServerAccessToken && hasRefreshToken && !authStore.accessToken) {
			bootstrapAuth('refresh');
		}
		// Case 4 (no-op): already authenticated with an unchanged identity (handled
		// by the auto-refresh timer + 401 interceptor), or browsing as a guest.
	});

	// Fetch backend version on initial mount
	onMount(async () => {
		if (data.embed) return;

		// Hydration marker: interactions dispatched before hydration are silently
		// lost, so the E2E goto() helper waits for this attribute (tests/e2e).
		// The chunk-failure guard also reads it (hydration-guard.ts, #1558).
		document.body.dataset.hydrated = 'true';
		await appStore.fetchBackendVersion();
	});
</script>

<svelte:head>
	{#if data.siteVerification?.google}
		<meta name="google-site-verification" content={data.siteVerification.google} />
	{/if}
	{#if data.siteVerification?.bing}
		<meta name="msvalidate.01" content={data.siteVerification.bing} />
	{/if}
</svelte:head>

<!-- Outside the embed branch: embed documents and the app shell both get org colors.
	On a custom domain (tenant mode, #1055) the whole site is the org's, so its theme
	applies on every page; an org-scoped page's own theme still wins. -->
<OrgBrandStyle theme={page.data.brandTheme ?? page.data.tenant?.brand_theme ?? null} />

{#if data.embed}
	<!--
		Embed documents (#689) get no app shell: no ModeWatcher (localStorage is
		partitioned inside a third-party iframe — the theme is applied to <html>
		server-side instead), no TanStack Query provider, no toaster, no banners.
		They are also `csr = false`, so none of the above ships to the browser
		either. See src/routes/embed/.
	-->
	{@render children()}
{:else}
	<!--
		`disableHeadScriptInjection` (#816): mode-watcher's own FOUC snippet is
		injected via {@html} as a BARE inline <script>. Its `nonce` prop can't help
		us — SvelteKit's per-response nonce is only interpolated into app.html
		(`%sveltekit.nonce%`) and is never exposed to components or load functions —
		so under our production CSP (`script-src 'self' 'nonce-…'`) the browser
		refused it and logged a violation on EVERY page load. The snippet never ran
		anyway: the equivalent nonced script in src/app.html does the same job (same
		'mode-watcher-mode' storage key, same `dark` class, same colorScheme), so
		turning the injection off changes nothing but the console noise. Keep the two
		in sync — app.html is now the ONLY anti-FOUC script.
	-->
	<!-- First focusable element on every page: must precede the banners. -->
	<SkipLink />
	<ModeWatcher disableHeadScriptInjection />
	<QueryClientProvider client={queryClient}>
		<!-- Below the sticky header (h-16 + border = 65px) so toasts never cover the header menus or the fixed bottom bars. -->
		<Toaster
			richColors
			position="top-center"
			offset={{ top: '4.75rem' }}
			mobileOffset={{ top: '4.75rem', right: '1rem', left: '1rem' }}
		/>
		<ImpersonationBanner />
		<DemoBanner />
		<MaintenanceBanner />
		{@render children()}
	</QueryClientProvider>
{/if}
