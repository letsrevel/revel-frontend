/**
 * Referrer policy of a page opened from an email (or hand-off) link.
 *
 * Not `no-referrer`: the browser then sends `Origin: null` on a native
 * (no-JavaScript) form POST, and SvelteKit's origin check answers 403.
 * Not `same-origin`: it puts the full URL, token included, in same-origin
 * Referers. `strict-origin` keeps the real Origin and sends only the origin,
 * never the path or query.
 */
export const TOKEN_PAGE_REFERRER_POLICY = 'strict-origin';
