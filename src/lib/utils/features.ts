import type { FeaturesSchema } from '$lib/api/generated/types.gen';

/** User-facing capability flags mirrored from the backend `GET /version`. */
export type Features = FeaturesSchema;

/**
 * Fail-open defaults. When `/version` is unreachable or a flag is absent we
 * treat the capability as ENABLED, preserving current behaviour. The backend
 * stays the source of truth (it still returns 403/404), so this hiding is
 * best-effort UX only. SSO providers are NOT a flag here — they come from the
 * version payload's `sso_providers` list via `$lib/server/features`'s
 * `getSsoProviders()` and fail CLOSED (no providers → no SSO buttons).
 */
export const DEFAULT_FEATURES: Features = {
	organization_creation: true,
	telegram: true,
	llm_evaluation: true,
	/*
	 * The fail-CLOSED flags. Each gates a surface that does not exist when the
	 * flag is off, so the fail-open default would not "preserve current
	 * behaviour" — it would render links that dead-end on a 404 page whenever
	 * `/version` is briefly unreachable. Hiding a working capability for the
	 * duration of a blip is the cheaper failure. (Only successful `/version`
	 * reads are cached, so a blip does not stick for the 5-minute TTL.)
	 *
	 * - `referral_applications`: `/referral/apply` 404s server-side and the
	 *   backend refuses `POST /referral/apply` with a 404 of its own.
	 * - `oauth_provider`: `/oauth/authorize`, `/account/connected-apps` and
	 *   `/account/developer-apps` 404 in their `+page.ts`, and every
	 *   `/api/oauth/*` route answers 404 while the provider has no signing key.
	 * - `org_webhooks`: the org admin Webhooks pages 404 in their
	 *   `+page.server.ts`, and every `/organization-admin/{slug}/webhooks/*`
	 *   route answers 404 (`org_webhooks_disabled`) while the backend's
	 *   `WEBHOOKS_ORG_ENABLED` is off.
	 * - `ownership_transfer`: the transfer pages 404 in their server loads, and
	 *   every ownership transfer endpoint answers 404 while the backend's
	 *   `FEATURE_ORGANIZATION_TRANSFER` is off.
	 * - `mcp`: the backend's MCP server is off. No UI reads it yet.
	 */
	referral_applications: false,
	oauth_provider: false,
	org_webhooks: false,
	ownership_transfer: false,
	mcp: false,
	accountless_subscriptions: false
};

export function resolveFeatures(raw?: Partial<Features> | null): Features {
	return { ...DEFAULT_FEATURES, ...(raw ?? {}) };
}
