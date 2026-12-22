// src/routes/sitemap-static.xml/server.test.ts
import { describe, it, expect } from 'vitest';
import { GET } from './+server';

async function fetchSitemap(origin = 'https://letsrevel.io'): Promise<string> {
	const response = await GET({
		url: new URL(`${origin}/sitemap-static.xml`),
		locals: { tenant: null }
	} as unknown as Parameters<typeof GET>[0]);
	return response.text();
}

function entry(body: string, loc: string): string {
	const block = body.split('<url>').find((b) => b.includes(`<loc>${loc}</loc>`));
	expect(block, `no <url> for ${loc}`).toBeDefined();
	return block as string;
}

describe('GET /sitemap-static.xml (#994)', () => {
	it('single-URL pages carry no hreflang alternates', async () => {
		const body = await fetchSitemap();
		for (const loc of ['https://letsrevel.io/', 'https://letsrevel.io/events']) {
			expect(entry(body, loc)).not.toContain('xhtml:link');
		}
	});

	it('landing pages keep all per-locale alternates plus x-default', async () => {
		const block = entry(await fetchSitemap(), 'https://letsrevel.io/de/eventbrite-alternative');
		expect(block.match(/<xhtml:link /g)).toHaveLength(7);
		expect(block).toContain('hreflang="pt" href="https://letsrevel.io/pt/eventbrite-alternative"');
		expect(block).toContain(
			'hreflang="x-default" href="https://letsrevel.io/eventbrite-alternative"'
		);
	});
});

const locs = (body: string): string[] => [...body.matchAll(/<loc>(.*?)<\/loc>/g)].map((m) => m[1]);

describe('GET /sitemap-static.xml on the canonical site and elsewhere (#1359)', () => {
	it.each(['https://letsrevel.io', 'http://letsrevel.io', 'https://www.letsrevel.io'])(
		'%s lists all 49 pages, on the request origin',
		async (origin) => {
			const all = locs(await fetchSitemap(origin));
			// 7 static pages + 7 landing pages in 6 languages.
			expect(all).toHaveLength(49);
			expect(all).toContain(`${origin}/`);
			expect(all.every((loc) => loc.startsWith(`${origin}/`))).toBe(true);
		}
	);

	it('another instance lists only its own pages', async () => {
		const origin = 'https://events.example.org';
		const body = await fetchSitemap(origin);
		expect(locs(body)).toEqual(
			['/events', '/organizations', '/login', '/register', '/legal/privacy', '/legal/terms'].map(
				(path) => `${origin}${path}`
			)
		);
		expect(body).not.toContain('hreflang');
	});
});
