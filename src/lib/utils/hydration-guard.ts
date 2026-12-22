/**
 * Keeps the server-rendered page when a script chunk fails on the first page
 * load (#1558). `src/hooks.client.ts` connects this to SvelteKit and explains
 * the internal behaviour of SvelteKit that it relies on.
 */

const chunkErrors = new WeakSet<object>();

function recordChunkError(event: VitePreloadErrorEvent): void {
	const error: unknown = event.payload;
	if (typeof error === 'object' && error !== null) chunkErrors.add(error);
}

/**
 * Records each error that Vite reports for a failed chunk. Vite throws the same
 * object again, so the guard compares identity and not the browser's error text,
 * which is different in each browser.
 */
export function watchChunkErrors(): void {
	window.addEventListener('vite:preloadError', recordChunkError);
}

/** With `ssr = false` the server sends only the start script: there is no page to keep. */
function hasServerContent(): boolean {
	return document.querySelector('[data-app-root] > :not(script)') !== null;
}

/**
 * A form that is not explicitly a GET form can need JavaScript, so its page shows
 * the error page:
 * - Without a `method`, a script handles the submit (a poll vote). Without that
 *   script the browser reloads the page and the input is lost.
 * - A POST form can start a flow that needs JavaScript to finish: an email change
 *   can continue with a two-factor code, and the code inputs need JavaScript.
 *
 * A search or filter form that works without JavaScript must set `method="get"`,
 * or its page is not kept.
 */
function hasScriptedForm(): boolean {
	return document.querySelector('[data-app-root] form:not([method="get" i])') !== null;
}

/** The root layout sets this marker when it mounts, which ends the first hydration. */
function isHydrated(): boolean {
	return document.body.dataset.hydrated === 'true';
}

/**
 * Signed-in pages load their data in the browser, so the server sends many of
 * them with only a loading spinner. The error page helps more than an endless spinner.
 */
function isSignedInRoute(routeId: string | null): boolean {
	return routeId?.startsWith('/(auth)/') ?? false;
}

/** True when the visitor must keep the server-rendered page instead of the error page. */
export function shouldKeepServerPage(error: unknown, routeId: string | null): boolean {
	return (
		typeof error === 'object' &&
		error !== null &&
		chunkErrors.has(error) &&
		!isHydrated() &&
		!isSignedInRoute(routeId) &&
		hasServerContent() &&
		!hasScriptedForm()
	);
}
