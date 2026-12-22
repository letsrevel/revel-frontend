import { afterEach, describe, expect, it } from 'vitest';
import { env } from '$env/dynamic/public';
import {
	DEFAULT_CANONICAL_ORIGIN,
	isCanonicalSite,
	marketingOrigin,
	parseCanonicalOrigin
} from './canonical-site';

const setting = env as Record<string, string | undefined>;

afterEach(() => {
	delete setting.PUBLIC_CANONICAL_ORIGIN;
});

describe('parseCanonicalOrigin', () => {
	it.each([
		undefined,
		'',
		'   ',
		'https://',
		'https//events.example.org',
		'ftp://events.example.org',
		'https://a.example.org,https://b.example.org',
		'events.example.org;www.example.org',
		'"events.example.org"',
		'https://*.example.org',
		'http://frontend:3000'
	])('%j falls back to letsrevel.io', (value) => {
		expect(parseCanonicalOrigin(value)).toBe(DEFAULT_CANONICAL_ORIGIN);
	});

	it.each([
		['https://events.example.org', 'https://events.example.org'],
		['https://events.example.org/some/path/', 'https://events.example.org'],
		[' events.example.org ', 'https://events.example.org'],
		['https:/events.example.org', 'https://events.example.org'],
		['events.example.org/de', 'https://events.example.org'],
		['https://my_host.example.org', 'https://my_host.example.org'],
		['münchen.example', 'https://xn--mnchen-3ya.example'],
		['[::1]:5173', 'https://[::1]:5173'],
		['http://localhost:5173', 'http://localhost:5173'],
		['localhost:5173', 'https://localhost:5173']
	])('%j is read as %s', (value, origin) => {
		expect(parseCanonicalOrigin(value)).toBe(origin);
	});
});

describe('isCanonicalSite', () => {
	// Production must keep its own marketing pages and sitemap whatever the proxy forwards.
	it.each([
		'https://letsrevel.io/',
		'http://letsrevel.io/',
		'https://www.letsrevel.io/',
		'https://LETSREVEL.IO/',
		'https://letsrevel.io:3000/'
	])('%s is canonical by default', (href) => {
		const url = new URL(href);
		expect(isCanonicalSite(url)).toBe(true);
		expect(marketingOrigin(url)).toBe(url.origin);
	});

	it.each([
		'https://demo.letsrevel.io/',
		'https://beta.letsrevel.io/',
		'https://events.example.org/',
		'https://letsrevel.io.example.org/',
		'http://localhost:5173/'
	])('%s is not canonical by default', (href) => {
		const url = new URL(href);
		expect(isCanonicalSite(url)).toBe(false);
		expect(marketingOrigin(url)).toBe('https://letsrevel.io');
	});

	it('follows PUBLIC_CANONICAL_ORIGIN', () => {
		setting.PUBLIC_CANONICAL_ORIGIN = 'https://www.example.org';
		expect(isCanonicalSite(new URL('https://example.org/'))).toBe(true);
		expect(marketingOrigin(new URL('https://letsrevel.io/'))).toBe('https://www.example.org');
	});
});
