import type { Handle, HandleFetch } from '@sveltejs/kit';
import { redirect } from '@sveltejs/kit';
import { z } from 'zod';
import { sequence } from '@sveltejs/kit/hooks';
import { env } from '$env/dynamic/private';
import { i18nHandle } from '$lib/i18n';
import { tokenRefresh } from '$lib/api/generated';
// Side effect: register the shared API client's interceptors (Accept-Language
// from the request-scoped locale, encoding guards) at server start. SSR loads
// this module anyway via the auth store, but a form action on a cold server can
// run before any page renders, and its backend errors would then come back in
// the backend's default language instead of the UI's.
import { client as apiClient } from '$lib/api/client';
import { installRequestScopedFetch } from '$lib/server/api-fetch';
import { API_BASE_URL } from '$lib/config/api';
import { prepareApiRequest } from '$lib/server/tenant-fetch';
import { appendCspApiOrigin, relaxCspFrameAncestors } from '$lib/server/csp';
import { ROOT_ATTRIBUTES_PLACEHOLDER, rootAttributesFor } from '$lib/server/embed';
import { isEmbedPath } from '$lib/embed/constants';
import { requiresAuth, loginRedirectPath } from '$lib/server/auth-guard';
import { handleDocumentCacheControl } from '$lib/server/document-cache';
import {
	getAccessTokenCookieOptions,
	getAuthCookieOptions,
	getClientCookieOptions,
	getRefreshTokenCookieOptions,
	getRememberMeCookieOptions
} from '$lib/utils/cookies';
import { log } from '$lib/server/logger';
import { sessionRememberMe } from '$lib/server/session';
import { handleTenant } from '$lib/server/tenant';
import { handleTenantRouting } from '$lib/server/tenant-routing';
import { handleTenantHead } from '$lib/server/tenant-head';
import { startMetricsServer } from '$lib/server/metrics';
import { handleRequestLogging, handleSsrError, redactTokens } from '$lib/server/request-logging';

// Start the internal Prometheus metrics listener (production-only, guarded so
// dev/HMR/tests never bind the port). Importing metrics also registers the
// custom collectors used by the request-logging and error hooks.
startMetricsServer();

// Server-side SDK calls default to the request's `event.fetch`, so each one goes
// through `handleFetch` below (INTERNAL_API_URL + visitor IP), even when the
// call site does not pass `fetch` (#1498).
installRequestScopedFetch(apiClient);

/** Server-side hooks: tenant host, auth (JWT decode/refresh), i18n, CSP, caching. */

/**
 * Zod schema for the JWT claims we rely on. Every field is optional because the
 * payload is untrusted data. `.passthrough()` keeps extra standard claims
 * (iat, jti, …) without requiring them.
 */
const jwtPayloadSchema = z
	.object({
		user_id: z.string().optional(),
		sub: z.string().optional(),
		email: z.string().optional(),
		exp: z.number().optional()
	})
	.passthrough();

type JwtPayload = z.infer<typeof jwtPayloadSchema>;

/**
 * Decode JWT token to extract user information.
 * The decoded payload is validated at runtime via Zod so only known claim
 * shapes are accepted. Returns null on structural or validation failure.
 */
function decodeJWT(token: string): JwtPayload | null {
	try {
		const parts = token.split('.');
		if (parts.length !== 3) return null;

		// Decode the payload (second part)
		const payload = parts[1];
		const decoded = Buffer.from(payload, 'base64url').toString('utf-8');
		const parsed = jwtPayloadSchema.safeParse(JSON.parse(decoded));

		if (!parsed.success) {
			log.error('jwt_payload_invalid', { issues: parsed.error.issues });
			return null;
		}

		return parsed.data;
	} catch (error) {
		log.error('jwt_decode_failed', { error });
		return null;
	}
}

/**
 * Whether a decoded JWT is expired (or expires within `skewSeconds`).
 * A token with no numeric `exp` is treated as unusable so we fall back to a
 * refresh rather than trusting it.
 */
function isAccessTokenExpired(decoded: { exp?: number } | null, skewSeconds = 30): boolean {
	if (!decoded || typeof decoded.exp !== 'number') return true;
	return decoded.exp <= Date.now() / 1000 + skewSeconds;
}

/**
 * Exchange the refresh token for a fresh access token, set the rotated cookies,
 * and populate `event.locals.user`. Returns true when a user was established.
 *
 * On a rejection the unusable access cookie is cleared but the refresh cookie
 * is KEPT: the rejection only proves the cookie THIS request carried is stale,
 * and deleting it could wipe a concurrent rotation's fresh token (#950). The
 * client clears a genuinely dead one (DELETE /api/auth/refresh). A transient
 * error leaves every cookie intact. Either way this request proceeds
 * anonymously and a failed refresh never breaks public SSR loads.
 */
async function refreshSession(
	event: Parameters<Handle>[0]['event'],
	refreshToken: string
): Promise<boolean> {
	const rememberMe = sessionRememberMe(event.cookies.get('remember_me') === 'true', event.locals);

	try {
		// `event.fetch` (not the global) so `handleFetch` below rewrites this call
		// to INTERNAL_API_URL — see #883.
		const { data, error: refreshError } = await tokenRefresh({
			body: { refresh: refreshToken },
			fetch: event.fetch
		});

		if (refreshError || !data || !data.access || !data.refresh) {
			log.warning('token_refresh_failed', { error: refreshError });
			event.cookies.delete('access_token', { path: '/', httpOnly: true, sameSite: 'lax' });
			return false;
		}

		event.cookies.set('access_token', data.access, getAccessTokenCookieOptions(rememberMe));
		event.cookies.set('refresh_token', data.refresh, getRefreshTokenCookieOptions(rememberMe));
		event.cookies.set(
			'remember_me',
			rememberMe ? 'true' : 'false',
			getRememberMeCookieOptions(rememberMe)
		);

		const decoded = decodeJWT(data.access);
		const id = decoded?.user_id || decoded?.sub;
		if (id) {
			event.locals.user = {
				id,
				email: decoded.email,
				accessToken: data.access
			};
			return true;
		}
		return false;
	} catch (error) {
		log.error('token_refresh_error', { error });
		// Don't block page load — user will appear logged out.
		return false;
	}
}

/**
 * Token capture hook - stores invitation tokens from URL params in cookies
 */
const handleTokenCapture: Handle = async ({ event, resolve }) => {
	// Check for organization token (?ot=)
	const orgToken = event.url.searchParams.get('ot');
	if (orgToken) {
		log.debug('org_token_captured');
		event.cookies.set('pending_org_token', orgToken, getAuthCookieOptions(60 * 60 * 24 * 7));
	}

	// Check for event token (?et=)
	const eventToken = event.url.searchParams.get('et');
	if (eventToken) {
		log.debug('event_token_captured');
		event.cookies.set('pending_event_token', eventToken, getAuthCookieOptions(60 * 60 * 24 * 7));
	}

	// Check for referral code (?ref=) — new code always prevails
	const referralCode = event.url.searchParams.get('ref');
	if (referralCode) {
		event.cookies.set('referral_code', referralCode, getClientCookieOptions(60 * 60 * 24 * 30));
	}

	return resolve(event);
};

/**
 * Embed document shell hook (#689)
 *
 * Fills the `%revel.rootAttributes%` placeholder in `src/app.html`. For
 * `/embed/*` requests with an explicit `?theme=light|dark` this stamps the
 * theme straight onto `<html>` (plus `data-theme-locked`, which tells the
 * anti-FOUC script in app.html to stand down); for every other request it
 * expands to the empty string.
 *
 * Doing it here rather than in the embed layout is what makes the theme work
 * with zero client-side JavaScript and with no flash: the class is present in
 * the very first byte of the document, and never depends on `localStorage`,
 * which is partitioned per host page inside a third-party iframe.
 */
const handleEmbedShell: Handle = async ({ event, resolve }) => {
	const rootAttributes = rootAttributesFor(event.url);
	// The placeholder only ever occurs in the first streamed chunk; latch so a
	// later chunk that happens to contain the same literal is left alone.
	let replaced = false;

	return resolve(event, {
		transformPageChunk: ({ html }) => {
			if (replaced || !html.includes(ROOT_ATTRIBUTES_PLACEHOLDER)) return html;
			replaced = true;
			return html.replace(ROOT_ATTRIBUTES_PLACEHOLDER, rootAttributes);
		}
	});
};

/**
 * Preload optimization hook
 * Limits modulepreload Link headers to prevent Chromium/Safari from hanging
 * on pages with many JS chunks (200+ modulepreloads causes browser issues)
 */
const handlePreloadOptimization: Handle = async ({ event, resolve }) => {
	const response = await resolve(event);

	// Only process HTML responses
	const contentType = response.headers.get('content-type');
	if (!contentType?.includes('text/html')) {
		return response;
	}

	// Get the Link header
	const linkHeader = response.headers.get('link');
	if (!linkHeader) {
		return response;
	}

	// Count modulepreload hints
	const preloadCount = (linkHeader.match(/modulepreload/g) || []).length;

	// If too many preloads, limit them to prevent browser hanging
	// Chromium and Safari hang with 200+ modulepreloads
	const MAX_PRELOADS = 50;
	if (preloadCount > MAX_PRELOADS) {
		// Parse Link header and keep only first MAX_PRELOADS modulepreloads
		const links = linkHeader.split(',').map((l) => l.trim());
		const modulePreloads: string[] = [];
		const otherLinks: string[] = [];

		for (const link of links) {
			if (link.includes('modulepreload')) {
				if (modulePreloads.length < MAX_PRELOADS) {
					modulePreloads.push(link);
				}
			} else {
				otherLinks.push(link);
			}
		}

		// Create new response with limited Link header
		const newHeaders = new Headers(response.headers);
		const newLinkHeader = [...otherLinks, ...modulePreloads].join(', ');
		newHeaders.set('link', newLinkHeader);

		return new Response(response.body, {
			status: response.status,
			statusText: response.statusText,
			headers: newHeaders
		});
	}

	return response;
};

/**
 * Runtime CSP hook
 *
 * The CSP in svelte.config.js is generated at BUILD time and therefore cannot
 * know the backend API origin, which is configured at RUNTIME via PUBLIC_API_URL
 * ($env/dynamic/public) — see #396. Without this, a prebuilt image deployed
 * against a different backend (e.g. the demo at demo-api.letsrevel.io) has that
 * origin blocked by `connect-src`/`img-src`/`media-src`, breaking API calls and
 * backend-served images.
 *
 * This hook appends the runtime origin (API_BASE_URL) to those directives in the
 * CSP response header SvelteKit emits. It is a no-op when there is no CSP header
 * (non-document responses), when the origin is already present (e.g. prod, where
 * the API origin matches), or when API_BASE_URL is not an http(s) origin.
 */
const handleCsp: Handle = async ({ event, resolve }) => {
	const response = await resolve(event);

	const csp = response.headers.get('content-security-policy');
	if (!csp) return response;

	// `/embed/*` exists to be framed by third-party sites, so the app-wide
	// `frame-ancestors 'none'` is loosened for those responses only (#689).
	// Everything else keeps the clickjacking defence.
	const withApiOrigin = appendCspApiOrigin(csp, API_BASE_URL);
	const patched = isEmbedPath(event.url.pathname)
		? relaxCspFrameAncestors(withApiOrigin)
		: withApiOrigin;
	if (patched === csp) return response;

	// SvelteKit's response headers are immutable; rebuild the response (same
	// pattern as handlePreloadOptimization) to set the patched policy.
	const headers = new Headers(response.headers);
	headers.set('content-security-policy', patched);
	return new Response(response.body, {
		status: response.status,
		statusText: response.statusText,
		headers
	});
};

/** The logout form submission: the action revokes the refresh cookie itself. */
function isLogoutSubmission(event: Parameters<Handle>[0]['event']): boolean {
	return event.request.method === 'POST' && event.url.pathname === '/logout';
}

/**
 * Authentication hook
 *
 * Decodes the access token from the `access_token` cookie to populate
 * `event.locals.user` for SSR convenience (page loads, layout data, logging).
 * The payload is Zod-validated at runtime; expired tokens are rejected.
 *
 * NOTE — no signature verification is performed here, by design. The frontend
 * does not hold the JWT signing secret. Every API call made during SSR (and all
 * client-side calls) forward the raw cookie value as `Authorization: Bearer …`
 * to the backend, which is the sole authoritative verifier of the signature and
 * all registered claims. A forged cookie can influence SSR rendering but cannot
 * grant access to any protected resource: the backend will 401 the request.
 */
export const handleAuth: Handle = async ({ event, resolve }) => {
	const accessToken = event.cookies.get('access_token');
	const refreshToken = event.cookies.get('refresh_token');

	log.debug('auth_request', {
		path: redactTokens(event.url.pathname, event.params),
		has_access_token: !!accessToken,
		has_refresh_token: !!refreshToken
	});

	// Decode the access token (if any) and check it's still valid. A structurally
	// valid JWT can still be EXPIRED — decoding alone doesn't catch that, so we
	// must inspect `exp`. An expired/malformed token used as-is makes the backend
	// 401 every SSR call, which surfaced as public pages failing to load until
	// the user manually logged out.
	const decoded = accessToken ? decodeJWT(accessToken) : null;
	const userId = decoded?.user_id || decoded?.sub;

	if (accessToken && decoded && userId && !isAccessTokenExpired(decoded)) {
		// Usable access token — populate locals.user directly. Requiring an id
		// (user_id/sub) here means a token with no identity claim is treated as
		// unusable and routed to refresh/clear below, rather than producing a
		// `locals.user` with an undefined id.
		event.locals.user = {
			id: userId,
			email: decoded.email,
			accessToken
		};
	} else if (refreshToken && isLogoutSubmission(event)) {
		// POST /logout revokes this very refresh token. Rotating it first would
		// only mint a pair that is revoked a moment later (and race the action's
		// read of the cookie), so leave the ORIGINAL cookie untouched for it.
		log.debug('token_refresh_skipped', { reason: 'logout' });
	} else if (refreshToken) {
		// No usable access token (missing, malformed, or expired) but a refresh
		// token exists — rotate it now so locals.user is set before any load runs.
		// Covers both cold start ("remember me") and expired-cookie poisoning.
		log.debug('token_refresh_attempt', {
			reason: accessToken ? 'access_token_expired' : 'access_token_missing'
		});
		await refreshSession(event, refreshToken);
	} else if (accessToken) {
		// Stale/malformed access token and nothing to refresh with — clear it so
		// the request (and any public SSR load) proceeds anonymously.
		log.warning('jwt_unusable', {
			reason: !decoded ? 'malformed' : !userId ? 'no_identity_claim' : 'expired'
		});
		event.cookies.delete('access_token', { path: '/', httpOnly: true, sameSite: 'lax' });
	}

	return resolve(event);
};

/**
 * Send unauthenticated visitors to the login page, preserving where they were
 * going.
 *
 * Without this, a guest who lands on an authenticated route gets whatever that
 * page does with a null token — and several do something worse than erroring.
 * `/account/memberships` renders an endless spinner: its queries are
 * `enabled: !!accessToken`, so with no token they never enable, never leave
 * `isPending`, and the section's loading gate never resolves. That page is now
 * the landing target for all seven `subscription_*` notification CTAs (backend
 * 9ad12921, closing #815), dunning included, and email clicks routinely arrive
 * in a browser with no live session.
 *
 * Implemented in `handle`, not in a `(auth)/+layout.server.ts`, because five
 * pages in the group set `export const ssr = false` — a layout server load
 * would not produce a real 302 for their initial document request, leaving the
 * redirect to happen client-side after a blank shell had already painted.
 *
 * Runs immediately after `handleAuth`, which is what populates `locals.user`
 * (including the cold-start refresh-token exchange) — so a returning user with
 * only a refresh cookie is recognised here rather than bounced to login.
 *
 * NOT a security boundary, and must never be treated as one. `locals.user` is
 * derived from an UNVERIFIED JWT decode (see `handleAuth`'s note above): the
 * backend is the sole authority and 401s a forged token. This hook only decides
 * where to point the browser. It is also why the guard is safe despite the
 * SvelteKit docs' warning against using `event.route` for authorization — that
 * warning concerns gating *data*, which this does not do.
 */
const handleAuthGuard: Handle = async ({ event, resolve }) => {
	if (requiresAuth(event.route.id) && !event.locals.user) {
		log.debug('auth_guard_redirect', { route_id: event.route.id });
		redirect(302, loginRedirectPath(event.url));
	}
	return resolve(event);
};

/**
 * Combine request logging, token capture, authentication, i18n, and preload
 * optimization hooks. handleRequestLogging is FIRST so it wraps and times the
 * whole chain. handleTenant is SECOND: it must run before anything that sets
 * cookies, reads the host or renders (a stray host gets a bare 404/503, never
 * the app shell), yet inside logging so those rejections are still timed/logged.
 * handleTenantRouting is THIRD (see tenant-routing.ts for what it does and why).
 */
export const handle = sequence(
	handleRequestLogging,
	handleTenant,
	handleTenantRouting,
	handleTokenCapture,
	handleEmbedShell,
	handleTenantHead,
	i18nHandle(),
	handleAuth,
	handleAuthGuard,
	handlePreloadOptimization,
	handleCsp,
	handleDocumentCacheControl
);

// Unhandled SSR errors → structured error log + SSR error metric (see module).
export const handleError = handleSsrError;

/**
 * SSR fetch interception
 *
 * When INTERNAL_API_URL is set (production: http://web:8000), API calls made
 * during SSR via the event-scoped `fetch` are rewritten from the public API
 * origin to the internal docker network — skipping the Cloudflare/Caddy
 * round-trip — and carry the real visitor IP in X-Real-IP / X-Forwarded-For,
 * so the backend geolocates ("nearest first"), logs, and rate-limits the
 * visitor instead of this server's egress IP.
 *
 * The public path cannot forward the IP: Caddy deliberately overwrites those
 * headers on any request arriving from outside (anti-spoofing). The visitor IP
 * comes from getClientAddress(), which adapter-node reads from the header
 * configured via ADDRESS_HEADER (set by Caddy on the frontend proxy).
 *
 * When INTERNAL_API_URL is unset (local dev, or as a rollback switch), SSR
 * fetches keep using the public API URL unchanged. See backend issue #487.
 */
export const handleFetch: HandleFetch = async ({ event, request, fetch }) => {
	const internalApiUrl = env.INTERNAL_API_URL;
	const isApi = prepareApiRequest(event, request);
	if (!internalApiUrl || !isApi) {
		return fetch(request);
	}

	// Buffer the body instead of re-wrapping the Request: `new Request(url, request)`
	// streams it (chunked, no Content-Length), Django's WSGI layer then reads 0 bytes
	// and every POST/PATCH arrived empty (422 on login/register). The public path
	// never hit this: Caddy/Cloudflare restore Content-Length; gunicorn here is direct.
	const body =
		request.method === 'GET' || request.method === 'HEAD' ? undefined : await request.arrayBuffer();
	const rewritten = new Request(internalApiUrl + request.url.slice(API_BASE_URL.length), {
		method: request.method,
		headers: request.headers,
		body,
		// Without the caller's signal the 3 s tenant-lookup timeout never fires in prod.
		signal: request.signal
	});
	// The visitor's request is always HTTPS in production; without this header
	// Django's SECURE_SSL_REDIRECT 301s internal plain-HTTP calls to
	// https://web:8000, where TLS meets gunicorn's plaintext port and times
	// out — which took every SSR page down on first deploy. Set it
	// unconditionally (not inside the getClientAddress() guard).
	rewritten.headers.set('x-forwarded-proto', 'https');
	// Forward the per-request id so the backend's structlog binds the same
	// request_id — frontend and backend lines for this request line up in Loki.
	if (event.locals.requestId) {
		rewritten.headers.set('x-request-id', event.locals.requestId);
	}
	try {
		const clientIp = event.getClientAddress();
		rewritten.headers.set('x-real-ip', clientIp);
		rewritten.headers.set('x-forwarded-for', clientIp);
	} catch {
		// getClientAddress() throws during prerendering — send without the IP
	}
	return fetch(rewritten);
};
