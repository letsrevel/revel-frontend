/**
 * After "back" (for example from Stripe) the browser can show the event page as
 * it was before the purchase: from the back/forward cache, or with the document
 * from its HTTP cache. A new pending ticket is then missing from the page, so a
 * signed-in user's status is loaded again. Call during component setup.
 */
export function refreshOnReturn(isSignedIn: () => boolean, refresh: () => Promise<void>): void {
	let stale = $state(isHistoryLoad());

	$effect(() => {
		const onPageShow = (event: PageTransitionEvent): void => {
			if (event.persisted) stale = true;
		};
		window.addEventListener('pageshow', onPageShow);
		return () => window.removeEventListener('pageshow', onPageShow);
	});

	// The session is restored after the first render: wait for it.
	$effect(() => {
		if (!stale || !isSignedIn()) return;
		stale = false;
		void refresh();
	});
}

/** Did a back or forward step load THIS document at this URL? */
function isHistoryLoad(): boolean {
	if (typeof window === 'undefined') return false;
	const [entry] = performance.getEntriesByType?.('navigation') ?? [];
	const navigation = entry as PerformanceNavigationTiming | undefined;
	// The entry stays for later navigations inside the app: compare the URL.
	return (
		navigation?.type === 'back_forward' &&
		new URL(navigation.name).pathname === window.location.pathname
	);
}
