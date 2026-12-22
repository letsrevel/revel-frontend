import { organizationGetOrganization } from '$lib/api';
import { isCanonicalSite } from '$lib/config/canonical-site';
import { orgOrigin } from '$lib/utils/org-links';
import { serverLinkContext } from '$lib/server/tenant-canonical';
import type { RequestHandler } from './$types';

const STATIC = [
	{ path: '/', changefreq: 'daily', priority: '1.0' },
	{ path: '/events', changefreq: 'hourly', priority: '0.9' },
	{ path: '/organizations', changefreq: 'daily', priority: '0.8' },
	{ path: '/login', changefreq: 'monthly', priority: '0.4' },
	{ path: '/register', changefreq: 'monthly', priority: '0.4' },
	{ path: '/legal/privacy', changefreq: 'monthly', priority: '0.3' },
	{ path: '/legal/terms', changefreq: 'monthly', priority: '0.3' }
];

const LANDING_SLUGS = [
	'eventbrite-alternative',
	'queer-event-management',
	'kink-event-ticketing',
	'self-hosted-event-platform',
	'privacy-focused-events',
	'community-first-event-platform',
	'club-membership-management'
];

const LANGS = ['en', 'de', 'it', 'fr', 'es', 'pt'] as const;
const PREFIX: Record<(typeof LANGS)[number], string> = {
	en: '',
	de: '/de',
	it: '/it',
	fr: '/fr',
	es: '/es',
	pt: '/pt'
};

function escapeXml(s: string): string {
	return s
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;')
		.replace(/'/g, '&apos;');
}

function landingAlternates(origin: string, slug: string): string {
	return (
		LANGS.map(
			(l) =>
				`<xhtml:link rel="alternate" hreflang="${l}" href="${escapeXml(`${origin}${PREFIX[l]}/${slug}`)}"/>`
		).join('') +
		`<xhtml:link rel="alternate" hreflang="x-default" href="${escapeXml(`${origin}/${slug}`)}"/>`
	);
}

function urlset(lines: string[]): Response {
	const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"
        xmlns:xhtml="http://www.w3.org/1999/xhtml">
${lines.join('\n')}
</urlset>`;
	return new Response(xml, {
		headers: {
			'Content-Type': 'application/xml; charset=utf-8',
			'Cache-Control': 'public, max-age=86400, stale-while-revalidate=604800'
		}
	});
}

export const GET: RequestHandler = async ({ url, locals, fetch }) => {
	// Tenant host: the org page (served at `/`) is the only static entry. No
	// marketing, landing, auth or platform pages (#1057).
	if (locals.tenant) {
		// `locals.tenant` carries no visibility, so ask the API anonymously: only a
		// public org page is indexable. A definitive "not public" (unlisted, or
		// 403/404/410) yields an empty urlset; a transient failure fails open so a
		// blip does not cache an empty sitemap for a day.
		try {
			const res = await organizationGetOrganization({ fetch, path: { slug: locals.tenant.slug } });
			if (
				res.data
					? res.data.visibility !== 'public'
					: [403, 404, 410].includes(res.response?.status ?? 0)
			) {
				return urlset([]);
			}
		} catch {
			// fail open
		}
		const loc = `${orgOrigin(locals.tenant, serverLinkContext(locals)) ?? url.origin}/`;
		return urlset([
			`<url>\n  <loc>${escapeXml(loc)}</loc>\n  <changefreq>daily</changefreq>\n  <priority>1.0</priority>\n</url>`
		]);
	}

	const baseUrl = url.origin;
	const lines: string[] = [];
	// Home and landing pages are Revel's marketing: on any other instance they are
	// canonical on the canonical site, so its sitemap leaves them out (#1359).
	const marketing = isCanonicalSite(url);

	for (const s of STATIC) {
		if (s.path === '/' && !marketing) continue;
		const loc = `${baseUrl}${s.path}`;
		lines.push(`<url>
  <loc>${escapeXml(loc)}</loc>
  <changefreq>${s.changefreq}</changefreq>
  <priority>${s.priority}</priority>
</url>`);
	}

	for (const slug of marketing ? LANDING_SLUGS : []) {
		for (const l of LANGS) {
			const loc = `${baseUrl}${PREFIX[l]}/${slug}`;
			lines.push(`<url>
  <loc>${escapeXml(loc)}</loc>
  ${landingAlternates(baseUrl, slug)}
  <changefreq>weekly</changefreq>
  <priority>${l === 'en' ? '0.8' : '0.7'}</priority>
</url>`);
		}
	}

	const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"
        xmlns:xhtml="http://www.w3.org/1999/xhtml">
${lines.join('\n')}
</urlset>`;

	return new Response(xml, {
		headers: {
			'Content-Type': 'application/xml; charset=utf-8',
			'Cache-Control': 'public, max-age=86400, stale-while-revalidate=604800'
		}
	});
};
