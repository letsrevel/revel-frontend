/**
 * First-party purchase attribution (#880 / BE #922).
 *
 * The four `utm_*` tags travel in the URL only — zero storage on the visitor's
 * device (no cookie, no local/sessionStorage, no referrer). The sanitiser is
 * byte-compatible with `revel-backend/src/events/schema/attribution.py`, which
 * re-sanitises at the boundary anyway (malformed values are dropped, never a 400).
 */
import type { TicketAttribution } from '$lib/api/generated/types.gen';

export const UTM_KEYS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content'] as const;
export type UtmKey = (typeof UTM_KEYS)[number];

const MAX_LEN = 100;
const ALLOWED_VALUE = /^[A-Za-z0-9._:-]+$/;

/** Trim, cap at 100 chars, allow-list charset; `null` when nothing survives. */
export function sanitizeUtmValue(raw: string | null | undefined): string | null {
	if (!raw) return null;
	const trimmed = raw.trim().slice(0, MAX_LEN);
	return ALLOWED_VALUE.test(trimmed) ? trimmed : null;
}

/** The sanitised campaign tags on `url`, or `null` when none survive. */
export function readAttributionFromUrl(url: URL): TicketAttribution | null {
	const attribution: TicketAttribution = {};
	for (const key of UTM_KEYS) {
		const value = sanitizeUtmValue(url.searchParams.get(key));
		if (value !== null) attribution[key] = value;
	}
	return Object.keys(attribution).length > 0 ? attribution : null;
}

/**
 * Browser-only convenience over `readAttributionFromUrl` for checkout
 * mutations, which run client-side at reserve time. Kept here (plain .ts)
 * so `.svelte.ts` controllers don't construct a transient URL themselves.
 */
export function readAttributionFromCurrentUrl(): TicketAttribution | null {
	return readAttributionFromUrl(new URL(window.location.href));
}

/**
 * Carry the current page's campaign tags onto an internal href (the public-surface
 * "UTM carry", spec §4). Returns `href` untouched when the current URL has no tags;
 * never overwrites a `utm_*` key the href already carries. Accepts path-absolute
 * and `?`-only hrefs; returns a path-relative href (path + search + hash) for same-origin hrefs and a full URL for cross-origin ones.
 */
export function withUtmParams(href: string, currentUrl: URL): string {
	const tags = readAttributionFromUrl(currentUrl);
	if (!tags) return href;
	const url = new URL(href, currentUrl);
	for (const key of UTM_KEYS) {
		const value = tags[key];
		if (value !== undefined && !url.searchParams.has(key)) url.searchParams.set(key, value);
	}
	// Cross-origin hrefs (an org's custom domain, #1056) keep their origin.
	if (url.origin !== currentUrl.origin) return url.toString();
	return url.pathname + url.search + url.hash;
}

/** `?from=` value of the "Powered by Revel" line on event and series pages. */
export const POWERED_BY_FROM = 'powered-by';

/**
 * Campaign query for one of our OWN landing CTAs (#1002), tagged so organic/SEO
 * sign-ups can be told apart from "direct" ones: `revel / landing / <campaign> /
 * <placement>`. `campaign` is the landing slug (`home` for the homepage); locale
 * variants of a page share it. `placement` names the CTA (`hero`, `close`).
 *
 * An inbound campaign wins, as in the embed (#880): when `currentUrl` already
 * carries a valid `utm_source` (someone arrived from an external campaign), its
 * tags are carried verbatim instead, so the org is credited to that campaign
 * rather than to our own landing page.
 *
 * A visitor who came from the "Powered by Revel" line (`?from=powered-by`) gets
 * `medium` = `powered-by`. That link carries no `utm_*` itself, so it cannot
 * overwrite the organizer's ticket attribution.
 */
export function landingAttributionQuery(
	campaign: string,
	placement: string,
	currentUrl?: URL
): string {
	const inbound = currentUrl ? readAttributionFromUrl(currentUrl) : null;
	if (inbound?.utm_source) {
		const params = new URLSearchParams();
		for (const key of UTM_KEYS) {
			const value = inbound[key];
			if (value) params.set(key, value);
		}
		return params.toString();
	}
	return new URLSearchParams({
		utm_source: 'revel',
		utm_medium:
			currentUrl?.searchParams.get('from') === POWERED_BY_FROM ? POWERED_BY_FROM : 'landing',
		utm_campaign: campaign,
		utm_content: placement
	}).toString();
}

/** The tagged create-org path for a landing CTA; relative, ready to be a `returnUrl`. */
export function landingCreateOrgPath(
	campaign: string,
	placement: string,
	currentUrl?: URL
): string {
	return `/create-org?${landingAttributionQuery(campaign, placement, currentUrl)}`;
}

/**
 * Tag a landing-page CTA href (#1002). `/register` keeps the tags through sign-up
 * by sending the user on to the tagged create-org page via `?returnUrl=`;
 * `/create-org` gets the tags directly. Any other href is returned untouched.
 */
export function tagLandingCtaHref(
	href: string,
	campaign: string,
	placement: string,
	currentUrl?: URL
): string {
	const target = landingCreateOrgPath(campaign, placement, currentUrl);
	if (href === '/register') return `/register?returnUrl=${encodeURIComponent(target)}`;
	if (href === '/create-org') return target;
	return href;
}

/**
 * Short "source · campaign" line for an admin ticket row (#880 follow-up).
 * Falls back to "medium · content" when neither source nor campaign is
 * present; `null` when the ticket carries no attribution at all (renders
 * nothing — the values are raw tags, never i18n'd).
 */
export function formatTicketAttributionLine(
	attribution: TicketAttribution | null | undefined
): string | null {
	if (!attribution) return null;
	const primary = [attribution.utm_source, attribution.utm_campaign].filter(
		(v): v is string => !!v
	);
	const parts =
		primary.length > 0
			? primary
			: [attribution.utm_medium, attribution.utm_content].filter((v): v is string => !!v);
	return parts.length > 0 ? parts.join(' · ') : null;
}
