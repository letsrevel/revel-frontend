import { TOKEN_PAGE_REFERRER_POLICY } from '$lib/utils/referrer-policy';

/**
 * Headers for a page that holds a link token or a temp token: never cache it,
 * never leak its URL by Referer. SvelteKit throws when one header is set twice,
 * so a request whose load calls this must not call it from the action too.
 */
export function tokenPageHeaders(setHeaders: (headers: Record<string, string>) => void): void {
	setHeaders({ 'Cache-Control': 'no-store', 'Referrer-Policy': TOKEN_PAGE_REFERRER_POLICY });
}
