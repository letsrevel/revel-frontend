import { generateFaqJsonLd, generateSoftwareApplicationJsonLd } from './jsonld';
import { marketingOrigin } from '$lib/config/canonical-site';
import type { LandingPageContent } from '$lib/data/landing-pages';

/**
 * Build the extra JSON-LD blocks every landing page emits:
 * - SoftwareApplication (Revel), on the canonical site (#1359)
 * - FAQPage from the page's faq[]
 */
export function landingExtras(content: LandingPageContent, origin: string): object[] {
	return [
		generateSoftwareApplicationJsonLd({
			name: 'Revel',
			url: marketingOrigin(new URL(origin)),
			description: content.meta.description,
			operatingSystem: 'Web'
		}),
		generateFaqJsonLd(content.faq)
	];
}
