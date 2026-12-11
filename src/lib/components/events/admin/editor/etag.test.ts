import { describe, it, expect } from 'vitest';
import { readEtag, isPreconditionFailed, ifMatchHeaders, StaleEventError } from './etag';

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
