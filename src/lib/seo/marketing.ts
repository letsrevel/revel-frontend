import * as m from '$lib/paraglide/messages.js';
import { isCanonicalSite, marketingOrigin } from '$lib/config/canonical-site';
import { POWERED_BY_FROM } from '$lib/utils/attribution';
import { TWITTER_SITE, type Lang } from './constants';
import { landingPageHreflang } from './hreflang';
import { generateBreadcrumbJsonLd, generateWebSiteJsonLd } from './jsonld';
import { defaultOgImage, defaultOgImageMeta, DEFAULT_OG_IMAGE_ALT } from './plain-page';
import { siteName } from './tenant';
import type { SeoConfig } from './types';

/**
 * SEO for the marketing pages (home and landing pages). Every instance ships them,
 * so on any host but the canonical site their canonical, hreflang and structured
 * data point at the same path there (#1359). `og:url` and the images stay on the serving
 * instance: social networks link a shared page to its `og:url`, so an operator's own
 * link must not turn into a link to the canonical site.
 * Tenant hosts never render these pages.
 */
export interface MarketingContext {
	url: URL;
	lang: Lang;
	ogLocale: string;
	alts: string[];
}

function marketingCanonical(url: URL): string {
	return isCanonicalSite(url) ? url.toString() : `${marketingOrigin(url)}${url.pathname}`;
}

/** `?from=powered-by` only counts sign-ups; it must not make a second home page. */
function withoutPoweredBy(url: URL): URL {
	if (url.searchParams.get('from') !== POWERED_BY_FROM) return url;
	const clean = new URL(url);
	clean.searchParams.delete('from');
	return clean;
}

export function homeSeo({ url, lang, ogLocale, alts }: MarketingContext): SeoConfig {
	const opts = { locale: lang };
	const pageUrl = withoutPoweredBy(url);
	const canonical = marketingCanonical(pageUrl);
	const ogTitle = m['seo.home.ogTitle']({}, opts);
	return {
		title: m['seo.home.title']({}, opts),
		description: m['seo.home.description']({}, opts),
		canonical,
		og: {
			type: 'website',
			title: ogTitle,
			// og:description has a tighter budget than the meta description:
			// social previews truncate around ~125 chars on mobile (#624).
			description: m['seo.home.ogDescription']({}, opts),
			url: pageUrl.toString(),
			...defaultOgImageMeta(url.origin),
			siteName: siteName(),
			locale: ogLocale,
			localeAlternate: alts
		},
		twitter: {
			card: 'summary_large_image',
			title: ogTitle,
			description: m['seo.home.twitterDescription']({}, opts),
			image: defaultOgImage(url.origin),
			imageAlt: DEFAULT_OG_IMAGE_ALT,
			site: TWITTER_SITE
		},
		hreflang: [],
		jsonLd: [generateWebSiteJsonLd(marketingOrigin(url))]
	};
}

export function landingSeo(
	{ url, ogLocale, alts }: MarketingContext,
	page: { slug: string; title?: string; description?: string; extraJsonLd?: object[] }
): SeoConfig {
	const title = page.title ?? page.slug;
	const description = page.description ?? '';
	const canonical = marketingCanonical(url);
	const siteOrigin = marketingOrigin(url);
	return {
		title,
		description,
		canonical,
		og: {
			type: 'website',
			title,
			description,
			url: url.toString(),
			...defaultOgImageMeta(url.origin),
			siteName: siteName(),
			locale: ogLocale,
			localeAlternate: alts
		},
		twitter: {
			card: 'summary_large_image',
			title,
			description,
			image: defaultOgImage(url.origin),
			imageAlt: DEFAULT_OG_IMAGE_ALT,
			site: TWITTER_SITE
		},
		hreflang: landingPageHreflang(siteOrigin, page.slug),
		jsonLd: [
			generateBreadcrumbJsonLd([
				{ name: 'Home', url: siteOrigin },
				{ name: title, url: canonical }
			]),
			...(page.extraJsonLd ?? [])
		]
	};
}
