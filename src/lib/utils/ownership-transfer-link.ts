import { replaceState } from '$app/navigation';

/**
 * Remove `token` from the address bar (other params stay), so the secret does not
 * sit in the browser history, a screenshot or a copied address. Call after mount.
 * The page keeps the token in its own state and in a hidden form field.
 */
export function stripTokenFromAddressBar(url: URL): void {
	if (!url.searchParams.has('token')) return;
	const next = new URL(url);
	next.searchParams.delete('token');
	// eslint-disable-next-line svelte/no-navigation-without-resolve -- same-page URL, only the query changes
	replaceState(`${next.pathname}${next.search}${next.hash}`, {});
}
