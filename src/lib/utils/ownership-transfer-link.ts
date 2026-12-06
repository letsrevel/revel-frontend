/**
 * Remove `token` from the address bar (other params stay), so the secret does not
 * sit in the browser history, a screenshot or a copied address. Call after mount.
 * The page keeps the token in its own state and in a hidden form field.
 */
export function stripTokenFromAddressBar(url: URL): void {
	if (!url.searchParams.has('token')) return;
	const next = new URL(url);
	next.searchParams.delete('token');
	// Raw history API on purpose: $app/navigation's replaceState throws when called
	// from onMount during hydration, and it would write the URL into history.state.
	// Same pattern as organization/membership/MembershipSection.svelte.
	window.history.replaceState(window.history.state, '', next.pathname + next.search + next.hash);
}
