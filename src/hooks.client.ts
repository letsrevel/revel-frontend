import type { ClientInit, HandleClientError } from '@sveltejs/kit';
import { shouldKeepServerPage, watchChunkErrors } from '$lib/utils/hydration-guard';

export const init: ClientInit = () => {
	watchChunkErrors();
};

/**
 * When a layout or page chunk fails during the first hydration, SvelteKit
 * replaces the server-rendered page with `+error.svelte`, which is `noindex`
 * (#1558). A promise that never settles stops hydration before that: the page
 * stays readable, and links do full page loads. `shouldKeepServerPage` lists the
 * pages that show the error page instead.
 *
 * This relies on internal details, not on documented contracts:
 * - SvelteKit: `_hydrate` awaits `handleError` BEFORE it loads the error page and
 *   clears the DOM.
 * - Vite: the preload helper reports the same error object that it throws.
 * CI does not run the browser spec that proves them, so run
 * `tests/e2e/regression/chunk-error.spec.ts` on every SvelteKit or Vite upgrade.
 */
export const handleError: HandleClientError = ({ error, event }) => {
	// Same as SvelteKit's default hook. A kept page logs too, so that it can be diagnosed.
	console.error(error);

	return shouldKeepServerPage(error, event.route.id)
		? new Promise<never>(() => undefined)
		: undefined;
};
