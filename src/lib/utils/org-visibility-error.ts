import type { EventStatusUpdatePayload } from '$lib/api/generated/types.gen';

/**
 * Parsers for the backend's organization-visibility refusals (issue #1470).
 *
 * Three error bodies exist:
 *
 * - `org_visibility_too_low` (HTTP 409): publishing an event (or widening a live
 *   event's visibility) needs a more open organization. Carries `required_min`,
 *   an optional `allowed` list of values the client may retry with, and an
 *   optional `can_change_org` flag (absent means true).
 * - `org_visibility_below_live_events` (a 4xx; the status is not relied on):
 *   lowering the organization's visibility would hide live events. Carries
 *   `required_min` and `blocking_events`.
 * - `org_visibility_change_not_permitted` (HTTP 403): the client sent
 *   `org_visibility` but the user may not change the organization.
 *
 * All guards are real predicates over `unknown`: no casts, no `any`.
 */

/**
 * Organization visibility values (`private` is never valid for organizations).
 * Local until the API client is regenerated; then replace it with the generated
 * enum type.
 */
export type OrgVisibility = 'public' | 'unlisted' | 'members-only' | 'staff-only';

/** From the most restrictive to the most open. */
const ORDER: readonly OrgVisibility[] = ['staff-only', 'members-only', 'unlisted', 'public'];

export function isOrgVisibility(value: unknown): value is OrgVisibility {
	return typeof value === 'string' && ORDER.some((v) => v === value);
}

function asRecord(value: unknown): Record<string, unknown> | null {
	return value && typeof value === 'object' && !Array.isArray(value)
		? Object.fromEntries(Object.entries(value))
		: null;
}

function optionalDetail(body: Record<string, unknown>): { detail?: string } {
	return typeof body.detail === 'string' && body.detail.trim() !== ''
		? { detail: body.detail }
		: {};
}

export interface OrgVisibilityTooLow {
	requiredMin: OrgVisibility;
	current?: OrgVisibility;
	allowed?: OrgVisibility[];
	/** False when the user lacks permission to change the organization. */
	canChangeOrg: boolean;
	detail?: string;
}

export function parseOrgVisibilityTooLow(err: unknown): OrgVisibilityTooLow | null {
	const body = asRecord(err);
	if (!body || body.code !== 'org_visibility_too_low') return null;
	if (!isOrgVisibility(body.required_min)) return null;

	const result: OrgVisibilityTooLow = {
		requiredMin: body.required_min,
		canChangeOrg: body.can_change_org !== false,
		...optionalDetail(body)
	};
	if (isOrgVisibility(body.current)) result.current = body.current;
	if (Array.isArray(body.allowed)) {
		const allowed = body.allowed.filter(isOrgVisibility);
		if (allowed.length > 0) result.allowed = allowed;
	}
	return result;
}

/** True for the 403 body sent when a user without permission sends `org_visibility`. */
export function isOrgVisibilityChangeNotPermitted(err: unknown): boolean {
	return asRecord(err)?.code === 'org_visibility_change_not_permitted';
}

export interface OrgVisibilityBelowLiveEvents {
	requiredMin: OrgVisibility;
	blockingEvents: number;
	detail?: string;
}

export function parseOrgVisibilityBelowLiveEvents(
	err: unknown
): OrgVisibilityBelowLiveEvents | null {
	const body = asRecord(err);
	if (!body || body.code !== 'org_visibility_below_live_events') return null;
	if (!isOrgVisibility(body.required_min)) return null;
	const count = body.blocking_events;
	if (typeof count !== 'number' || !Number.isInteger(count) || count < 0) return null;
	return { requiredMin: body.required_min, blockingEvents: count, ...optionalDetail(body) };
}

/**
 * The visibilities the organizer may pick from, most restrictive first.
 * Uses the backend's `allowed` list when it sends one; otherwise the minimum
 * plus `public`.
 */
export function orgVisibilityChoices(
	requiredMin: OrgVisibility,
	allowed?: OrgVisibility[]
): OrgVisibility[] {
	if (allowed && allowed.length > 0) {
		return ORDER.filter((v) => allowed.includes(v));
	}
	return requiredMin === 'public' ? ['public'] : [requiredMin, 'public'];
}

/**
 * Request-body fragment carrying the organizer's visibility choice on a retry.
 * Empty on the first attempt.
 *
 * TODO(#1470 regen): the generated request types have no `org_visibility` field
 * yet. Call sites spread this into their body object (`{ ...orgVisibilityBody(v) }`),
 * which the compiler accepts because spread members skip excess-property checks.
 * After the API client is regenerated, set the typed field directly and delete this.
 * For the status endpoint use `orgVisibilityStatusBody` (weak-type check rejects the spread).
 */
export function orgVisibilityBody(
	orgVisibility?: OrgVisibility
): { org_visibility: OrgVisibility } | Record<string, never> {
	return orgVisibility ? { org_visibility: orgVisibility } : {};
}

/**
 * Body of the status endpoint on a visibility retry. Its payload type has only
 * optional fields, so TypeScript rejects `{ org_visibility }` (weak-type check)
 * even through a spread.
 *
 * TODO(#1470 regen): the single cast below goes away once `org_visibility` is in
 * `EventStatusUpdatePayload`.
 */
export function orgVisibilityStatusBody(
	orgVisibility?: OrgVisibility
): EventStatusUpdatePayload | undefined {
	return orgVisibility
		? ({ org_visibility: orgVisibility } as unknown as EventStatusUpdatePayload)
		: undefined;
}
