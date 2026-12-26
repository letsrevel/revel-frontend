/**
 * True for a route param that is a stringified missing value (`/org/null`,
 * `/events/undefined`). No record has such a slug or id, so a load can answer
 * 404 without an API call. Exact values only: `undefined-events` is a real slug.
 */
export function isMissingParam(value: string): boolean {
	return value === 'null' || value === 'undefined';
}
