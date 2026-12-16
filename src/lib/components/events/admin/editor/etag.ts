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

/**
 * True when two ETags name the same version. The proxy chain changes the tag of a compressed
 * response: Cloudflare adds a weak `W/` prefix, and Caddy adds a `-gzip` style suffix. The same
 * version can so arrive with and without them. The tag itself is digits, so the comparison
 * ignores the prefix, the quotes and one trailing `-gzip`, `-zstd`, `-br` or `-deflate`.
 */
export function sameEtag(a: string, b: string): boolean {
	const strip = (tag: string): string =>
		tag
			.trim()
			.replace(/^W\//i, '')
			.replace(/^"(.*)"$/, '$1')
			.replace(/-(gzip|zstd|br|deflate)$/i, '');
	return strip(a) === strip(b);
}
