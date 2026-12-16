import { describe, it, expect } from 'vitest';
import { readEtag, isPreconditionFailed, ifMatchHeaders, StaleEventError, sameEtag } from './etag';

describe('etag helpers', () => {
	it('reads the ETag header from the response', () => {
		const response = new Response(null, { status: 200, headers: { ETag: '"abc"' } });
		expect(readEtag({ response })).toBe('"abc"');
	});

	it('returns null without a response or without an ETag header', () => {
		expect(readEtag(undefined)).toBeNull();
		expect(readEtag({})).toBeNull();
		expect(readEtag({ response: new Response(null, { status: 200 }) })).toBeNull();
	});

	it('detects a 412 response', () => {
		expect(isPreconditionFailed({ response: new Response(null, { status: 412 }) })).toBe(true);
		expect(isPreconditionFailed({ response: new Response(null, { status: 400 }) })).toBe(false);
		expect(isPreconditionFailed({})).toBe(false);
	});

	it('builds If-Match headers only when an ETag is known', () => {
		expect(ifMatchHeaders('"abc"')).toEqual({ 'If-Match': '"abc"' });
		expect(ifMatchHeaders(null)).toBeUndefined();
	});

	it('StaleEventError is an Error with its own name', () => {
		const e = new StaleEventError();
		expect(e).toBeInstanceOf(Error);
		expect(e.name).toBe('StaleEventError');
	});
});

describe('sameEtag', () => {
	it('ignores a weak W/ prefix added on the way (Cloudflare)', () => {
		expect(sameEtag('"1767225600000000"', 'W/"1767225600000000"')).toBe(true);
		expect(sameEtag('w/"1"', '"1"')).toBe(true);
	});

	it('ignores a compression suffix added by the proxy (Caddy)', () => {
		expect(sameEtag('"123"', 'W/"123-gzip"')).toBe(true);
		expect(sameEtag('"123"', '"123-gzip"')).toBe(true);
		expect(sameEtag('"123-zstd"', '"123-br"')).toBe(true);
		expect(sameEtag('"123-deflate"', 'W/"123"')).toBe(true);
	});

	it('tells two versions apart', () => {
		expect(sameEtag('"123"', 'W/"124-gzip"')).toBe(false);
		expect(sameEtag('"1"', '"2"')).toBe(false);
		expect(sameEtag('W/"1"', 'W/"2"')).toBe(false);
	});
});
