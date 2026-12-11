/**
 * ETag helpers for the event editor (#1400). The editor sends the ETag it holds
 * as `If-Match`, so a save never overwrites a change made somewhere else.
 */

/** The part of an SDK result these helpers read. */
interface ResultWithResponse {
	response?: Response;
}

/** The ETag header of a response, or null when the request had no response or no ETag. */
export function readEtag(result: ResultWithResponse | undefined): string | null {
	return result?.response?.headers?.get('ETag') ?? null;
}

/** True when the backend refused the write because the event changed since it was loaded. */
export function isPreconditionFailed(result: ResultWithResponse | undefined): boolean {
	return result?.response?.status === 412;
}

/** The event changed elsewhere since the editor loaded it (HTTP 412). */
export class StaleEventError extends Error {
	constructor() {
		super('The event changed since the editor loaded it.');
		this.name = 'StaleEventError';
	}
}

/** The headers of an update request: `If-Match` only when an ETag is known. */
export function ifMatchHeaders(etag: string | null): { 'If-Match': string } | undefined {
	return etag ? { 'If-Match': etag } : undefined;
}
