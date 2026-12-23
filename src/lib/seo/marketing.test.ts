// Marketing pages on the canonical site and on any other instance (#1359).
import { afterEach, describe, expect, it } from 'vitest';
import { env } from '$env/dynamic/public';
import { getLandingPageOrThrow } from '$lib/data/landing-pages';
import type { EventDetailSchema } from '$lib/api/generated/types.gen';
import { buildSeo } from './build';
import { landingExtras } from './landing';
import type { SeoConfig } from './types';

const setting = env as Record<string, string | undefined>;
const SITE = 'https://letsrevel.io';
const OTHER = 'https://events.example.org';
const SLUG = 'eventbrite-alternative';

afterEach(() => {
	delete setting.PUBLIC_CANONICAL_ORIGIN;
});

const home = (href: string): SeoConfig =>
	buildSeo({ kind: 'home', url: new URL(href), lang: 'en' });

function landing(href: string): SeoConfig {
	const url = new URL(href);
	const content = getLandingPageOrThrow('de', SLUG);
	return buildSeo({
		kind: 'landing',
		url,
		lang: 'de',
		slug: SLUG,
		title: content.meta.title,
		description: content.meta.description,
		extraJsonLd: landingExtras(content, url.origin)
	});
}

/** Every URL that tells search engines where the page lives. */
const identity = (cfg: SeoConfig): string =>
	JSON.stringify([cfg.canonical, cfg.hreflang, cfg.jsonLd]);

describe('marketing pages on another instance', () => {
	it('home: canonical and WebSite point at the canonical site, a shared link does not', () => {
		const cfg = home(`${OTHER}/?utm_source=x`);
		expect(cfg.canonical).toBe(`${SITE}/`);
		expect(cfg.og.url).toBe(`${OTHER}/?utm_source=x`);
		expect(identity(cfg)).not.toContain(OTHER);
		expect(cfg.og.image).toBe(`${OTHER}/og-image-v3.png`);
	});

	it('landing: same path on the canonical site, in every language version', () => {
		const cfg = landing(`${OTHER}/de/${SLUG}`);
		expect(cfg.canonical).toBe(`${SITE}/de/${SLUG}`);
		expect(cfg.og.url).toBe(`${OTHER}/de/${SLUG}`);
		expect(cfg.hreflang).toHaveLength(7);
		expect(cfg.hreflang).toContainEqual({ lang: 'de', href: `${SITE}/de/${SLUG}` });
		expect(cfg.hreflang).toContainEqual({ lang: 'x-default', href: `${SITE}/${SLUG}` });
		expect(JSON.stringify(cfg.jsonLd)).toContain(SITE);
		expect(identity(cfg)).not.toContain(OTHER);
	});

	it('an operator with their own marketing pages keeps them', () => {
		setting.PUBLIC_CANONICAL_ORIGIN = OTHER;
		expect(home(`${OTHER}/`).canonical).toBe(`${OTHER}/`);
		expect(identity(landing(`${OTHER}/de/${SLUG}`))).not.toContain(SITE);
	});

	it("the instance's own pages keep their canonical", () => {
		const event = {
			name: 'Party',
			slug: 'party',
			description: 'x',
			start: '2099-01-01T18:00:00Z',
			end: '2099-01-01T23:00:00Z',
			organization: { name: 'Acme', slug: 'acme' }
		} as unknown as EventDetailSchema;
		const at = (path: string) => ({ url: new URL(`${OTHER}${path}`), lang: 'en' as const });
		const own = [
			buildSeo({ kind: 'events-listing', ...at('/events') }),
			buildSeo({ kind: 'orgs-listing', ...at('/organizations') }),
			buildSeo({ kind: 'event', event, indexable: true, ...at('/events/acme/party') }),
			// Legal text is written by each instance's operator, so it is not a copy of ours.
			buildSeo({ kind: 'legal', doc: 'privacy', ...at('/legal/privacy') }),
			buildSeo({ kind: 'legal', doc: 'terms', ...at('/legal/terms') })
		];
		expect(own.map((cfg) => cfg.canonical)).toEqual(
			['/events', '/organizations', '/events/acme/party', '/legal/privacy', '/legal/terms'].map(
				(path) => `${OTHER}${path}`
			)
		);
	});
});

describe('marketing pages on the canonical site', () => {
	it('the "Powered by Revel" link does not make a second home page', () => {
		const cfg = home(`${SITE}/?from=powered-by`);
		expect(cfg.canonical).toBe(`${SITE}/`);
		expect(cfg.og.url).toBe(`${SITE}/`);
		expect(home(`${SITE}/?a=1&from=powered-by`).canonical).toBe(`${SITE}/?a=1`);
		expect(home(`${SITE}/?from=other`).canonical).toBe(`${SITE}/?from=other`);
	});

	it('are self-canonical and keep the query string, as before', () => {
		expect(home(`${SITE}/?a=1`).canonical).toBe(`${SITE}/?a=1`);
		const cfg = landing(`${SITE}/de/${SLUG}`);
		expect(cfg.canonical).toBe(`${SITE}/de/${SLUG}`);
		expect(cfg.hreflang).toContainEqual({ lang: 'fr', href: `${SITE}/fr/${SLUG}` });
	});
});
