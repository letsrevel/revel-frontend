// src/lib/seo/build.test.ts
import { describe, it, expect } from 'vitest';
import { buildSeo } from '$lib/seo/build';
import type { EventDetailSchema, OrganizationRetrieveSchema } from '$lib/api/generated/types.gen';

const url = (path: string) => new URL(`https://letsrevel.io${path}`);

const fakeEvent = {
	id: 'e1',
	name: 'My Event',
	slug: 'my-event',
	description: 'desc',
	start: '2026-07-01T18:00:00Z',
	end: '2026-07-01T23:00:00Z',
	status: 'scheduled',
	requires_ticket: false,
	max_attendees: 0,
	attendee_count: 0,
	rsvp_before: null,
	address: null,
	city: null,
	logo: null,
	cover_art: null,
	event_series: null,
	organization: { id: 'o1', name: 'Acme', slug: 'acme', logo: null, cover_art: null }
} as unknown as EventDetailSchema;

describe('buildSeo', () => {
	it('home: emits WebSite + Org JSON-LD and no hreflang (single-URL page)', () => {
		const cfg = buildSeo({ kind: 'home', url: url('/'), lang: 'en' });
		expect(cfg.canonical).toBe('https://letsrevel.io/');
		expect(cfg.og.locale).toBe('en_US');
		expect(cfg.og.localeAlternate).toEqual(['de_DE', 'it_IT', 'fr_FR', 'es_ES', 'pt_PT']);
		expect(cfg.hreflang).toEqual([]);
		expect(cfg.jsonLd.some((j) => (j as Record<string, unknown>)['@type'] === 'WebSite')).toBe(
			true
		);
		expect(cfg.robots).toBeUndefined();
	});

	it('home: uses the versioned og-image and og:logo, and keeps og:description within budget', () => {
		const cfg = buildSeo({ kind: 'home', url: url('/'), lang: 'en' });
		// Versioned URLs: the assets are immutable-cached and scrapers key
		// their caches by URL, so the path must change with the artwork (#623).
		expect(cfg.og.image).toBe('https://letsrevel.io/og-image-v3.png');
		expect(cfg.og.logo).toBe('https://letsrevel.io/og-logo-v2.png');
		// Social previews truncate og:description around ~125 chars (#624).
		expect(cfg.og.description.length).toBeLessThanOrEqual(125);
	});

	// #994: only landing pages have per-locale URLs. Pages served at ONE URL (UI chrome
	// localized by cookie, content untranslated) must not claim language alternates.
	it.each([
		['events-listing', { kind: 'events-listing', url: url('/events'), lang: 'de' }],
		['orgs-listing', { kind: 'orgs-listing', url: url('/organizations'), lang: 'it' }],
		['legal', { kind: 'legal', url: url('/legal/privacy'), lang: 'fr', doc: 'privacy' }],
		[
			'event',
			{
				kind: 'event',
				url: url('/events/acme/my-event'),
				lang: 'es',
				event: fakeEvent,
				indexable: true
			}
		]
	] as const)('%s: emits no hreflang', (_kind, input) => {
		expect(buildSeo(input).hreflang).toEqual([]);
	});

	it('event indexable: includes Event + Breadcrumb JSON-LD; no robots tag', () => {
		const cfg = buildSeo({
			kind: 'event',
			url: url('/events/acme/my-event'),
			lang: 'en',
			event: fakeEvent,
			indexable: true
		});
		expect(cfg.title).toContain('My Event');
		expect(cfg.canonical).toBe('https://letsrevel.io/events/acme/my-event');
		expect(cfg.robots).toBeUndefined();
		const types = cfg.jsonLd.map((j) => (j as Record<string, unknown>)['@type']);
		expect(types).toContain('Event');
		expect(types).toContain('BreadcrumbList');
		expect(cfg.og.logo).toBe('https://letsrevel.io/og-logo-v2.png');
	});

	it('event: strips markdown from the description (meta, og and twitter)', () => {
		const cfg = buildSeo({
			kind: 'event',
			url: url('/events/acme/my-event'),
			lang: 'en',
			event: {
				...fakeEvent,
				description: '# Big Party\n## *A night to remember*\nCome join **all of us**!'
			} as typeof fakeEvent,
			indexable: true
		});
		const clean = 'Big Party A night to remember Come join all of us!';
		expect(cfg.description).toBe(clean);
		expect(cfg.og.description).toBe(clean);
		expect(cfg.twitter.description).toBe(clean);
	});

	it('event non-indexable: emits noindex,follow', () => {
		const cfg = buildSeo({
			kind: 'event',
			url: url('/events/acme/my-event'),
			lang: 'en',
			event: fakeEvent,
			indexable: false
		});
		expect(cfg.robots).toBe('noindex,follow');
	});

	it('landing: hreflang uses per-locale URLs, not same-URL', () => {
		const cfg = buildSeo({
			kind: 'landing',
			url: url('/de/eventbrite-alternative'),
			lang: 'de',
			slug: 'eventbrite-alternative'
		});
		const map = Object.fromEntries(cfg.hreflang.map((h) => [h.lang, h.href]));
		expect(map.en).toBe('https://letsrevel.io/eventbrite-alternative');
		expect(map.de).toBe('https://letsrevel.io/de/eventbrite-alternative');
		expect(map.it).toBe('https://letsrevel.io/it/eventbrite-alternative');
		expect(map['x-default']).toBe('https://letsrevel.io/eventbrite-alternative');
	});

	it('auth pages emit noindex,follow', () => {
		const cfg = buildSeo({
			kind: 'auth',
			url: url('/login'),
			lang: 'en',
			page: 'login'
		});
		expect(cfg.robots).toBe('noindex,follow');
	});

	it('referral-apply: emits noindex,follow, a matching canonical, a summary card, the default OG image and no JSON-LD', () => {
		const cfg = buildSeo({
			kind: 'referral-apply',
			url: url('/referral/apply'),
			lang: 'en'
		});
		expect(cfg.robots).toBe('noindex,follow');
		expect(cfg.canonical).toBe('https://letsrevel.io/referral/apply');
		expect(cfg.og.url).toBe(cfg.canonical);
		expect(cfg.twitter.card).toBe('summary');
		expect(cfg.og.image).toBe('https://letsrevel.io/og-image-v3.png');
		expect(cfg.jsonLd).toEqual([]);
	});

	// Regression guard: `legal` and `auth`/`referral-apply` share the same
	// `plainPageSeo` helper but must diverge on `robots` — `legal` pages are
	// indexable and must carry NO `robots` key at all (not merely `undefined`),
	// while `auth` and `referral-apply` are noindex,follow. The extraction that
	// pulled `plainPageSeo` out of `build.ts` could easily have collapsed this
	// distinction.
	it('legal pages carry no robots key at all, unlike auth and referral-apply', () => {
		const legalCfg = buildSeo({ kind: 'legal', url: url('/privacy'), lang: 'en', doc: 'privacy' });
		expect('robots' in legalCfg).toBe(false);

		const termsCfg = buildSeo({ kind: 'legal', url: url('/terms'), lang: 'en', doc: 'terms' });
		expect('robots' in termsCfg).toBe(false);

		const authCfg = buildSeo({ kind: 'auth', url: url('/login'), lang: 'en', page: 'login' });
		expect(authCfg.robots).toBe('noindex,follow');

		const referralCfg = buildSeo({
			kind: 'referral-apply',
			url: url('/referral/apply'),
			lang: 'en'
		});
		expect(referralCfg.robots).toBe('noindex,follow');
	});

	it('org: robots follows indexable', () => {
		const org = { id: 'o1', name: 'Acme', slug: 'acme' } as unknown as OrganizationRetrieveSchema;
		const mk = (indexable: boolean) =>
			buildSeo({ kind: 'org', url: url('/org/acme'), lang: 'en', org, indexable });
		expect(mk(false).robots).toBe('noindex,follow');
		expect(mk(true).robots).toBeUndefined();
	});

	it('event: canonical and og:url use the org custom domain (#1056)', () => {
		const event = {
			...fakeEvent,
			organization: { ...fakeEvent.organization, custom_domain: 'events.example.com' }
		} as unknown as EventDetailSchema;
		const cfg = buildSeo({
			kind: 'event',
			url: url('/events/acme/my-event?x=1'),
			lang: 'en',
			event,
			indexable: true,
			linkContext: { tenant: null, customDomains: { enabled: true, platformOrigin: null } }
		});
		expect(cfg.canonical).toBe('https://events.example.com/events/acme/my-event?x=1');
		expect(cfg.og.url).toBe(cfg.canonical);
	});

	it('event: canonical ignores the custom domain while tenant mode is off or no context is given', () => {
		const event = {
			...fakeEvent,
			organization: { ...fakeEvent.organization, custom_domain: 'events.example.com' }
		} as unknown as EventDetailSchema;
		const base = {
			kind: 'event' as const,
			url: url('/events/acme/my-event'),
			lang: 'en' as const,
			event,
			indexable: true
		};
		const off = { tenant: null, customDomains: { enabled: false, platformOrigin: null } };
		expect(buildSeo({ ...base, linkContext: off }).canonical).toBe(
			'https://letsrevel.io/events/acme/my-event'
		);
		expect(buildSeo(base).canonical).toBe('https://letsrevel.io/events/acme/my-event');
	});

	it('event: canonical stays on the request origin without a custom domain', () => {
		const cfg = buildSeo({
			kind: 'event',
			url: url('/events/acme/my-event'),
			lang: 'en',
			event: fakeEvent,
			indexable: true
		});
		expect(cfg.canonical).toBe('https://letsrevel.io/events/acme/my-event');
	});

	it('ignores a malformed custom domain', () => {
		const event = {
			...fakeEvent,
			organization: { ...fakeEvent.organization, custom_domain: 'evil.com/x' }
		} as unknown as EventDetailSchema;
		const cfg = buildSeo({
			kind: 'event',
			url: url('/events/acme/my-event'),
			lang: 'en',
			event,
			indexable: true
		});
		expect(cfg.canonical).toBe('https://letsrevel.io/events/acme/my-event');
	});

	describe('titles with city and date', () => {
		const ev = {
			...fakeEvent,
			city: { name: 'Vienna' },
			timezone: 'Europe/Vienna',
			description: ''
		};
		const mk = (lang: 'en' | 'de', tenant?: { name: string }) =>
			buildSeo({
				kind: 'event',
				url: url('/events/acme/my-event'),
				lang,
				event: ev as unknown as EventDetailSchema,
				indexable: true,
				tenant: (tenant ?? null) as never
			});
		it('event: title has month, year and city; og/twitter keep the plain name', () => {
			const cfg = mk('en');
			expect(cfg.title).toBe('My Event · Jul 2026 · Vienna | Revel');
			expect(cfg.og.title).toBe('My Event');
			expect(cfg.twitter.title).toBe('My Event');
			expect(cfg.description).toContain('Jul 2026 · Vienna');
		});
		it('event: month follows the page language', () => {
			expect(mk('de').title).toMatch(/^My Event · Juli? 2026 · Vienna \| Revel$/);
		});
		it('event: tenant host keeps the tenant site name', () => {
			expect(mk('en', { name: 'Club' }).title).toBe('My Event · Jul 2026 · Vienna | Club');
		});
		it('org: city in the title on the platform, plain name on a tenant host', () => {
			const org = { id: 'o1', name: 'Acme', slug: 'acme', city: { name: 'Vienna' } };
			const mkOrg = (tenant?: { name: string }) =>
				buildSeo({
					kind: 'org',
					url: url('/org/acme'),
					lang: 'en',
					org: org as unknown as OrganizationRetrieveSchema,
					indexable: true,
					tenant: (tenant ?? null) as never
				});
			expect(mkOrg().title).toBe('Acme · Vienna | Revel');
			expect(mkOrg({ name: 'Acme' }).title).toBe('Acme');
		});
		it('org: no city keeps the old title', () => {
			const org = { id: 'o1', name: 'Acme', slug: 'acme', city: null };
			const cfg = buildSeo({
				kind: 'org',
				url: url('/org/acme'),
				lang: 'en',
				org: org as unknown as OrganizationRetrieveSchema,
				indexable: true
			});
			expect(cfg.title).toBe('Acme | Revel');
		});
		it('org: a long name is never truncated', () => {
			const name = 'Vienna Association for Very Long Organization Names and More';
			const mkOrg = (city: { name: string } | null) =>
				buildSeo({
					kind: 'org',
					url: url('/org/acme'),
					lang: 'en',
					org: { id: 'o1', name, slug: 'acme', city } as unknown as OrganizationRetrieveSchema,
					indexable: true
				});
			expect(mkOrg(null).title).toBe(`${name} | Revel`);
			expect(mkOrg({ name: 'Vienna' }).title).toBe(`${name} · Vienna | Revel`);
		});
	});
});
