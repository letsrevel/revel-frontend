/**
 * True for a route param that is a stringified missing value (`/org/null`,
 * `/events/undefined`), so a load can answer 404 without an API call. Exact
 * values only: `undefined-events` is a real slug. The backend does not reserve
 * the two exact words as slugs; an organization with that slug would get a 404.
 */
export function isMissingParam(value: string): boolean {
	return value === 'null' || value === 'undefined';
}
