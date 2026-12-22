import type { ClientInit, HandleClientError } from '@sveltejs/kit';
import { shouldKeepServerPage, watchChunkErrors } from '$lib/utils/hydration-guard';

export const init: ClientInit = () => {
	watchChunkErrors();
};

/**
 * When a layout or page chunk fails during the first hydration, SvelteKit
 * replaces the server-rendered page with `+error.svelte`, which is `noindex`
 * (#1558). A promise that never settles stops hydration before that: the page
 * stays readable, and links and native forms do full page loads.
 *
 * This relies on an internal detail of SvelteKit, not on a documented contract:
 * `_hydrate` awaits `handleError` BEFORE it loads the error page and clears the
 * DOM. CI does not run the browser spec that proves it, so run
 * `tests/e2e/regression/chunk-error.spec.ts` on every SvelteKit upgrade.
 */
export const handleError: HandleClientError = ({ error }) => {
	// Same as SvelteKit's default hook. A kept page logs too, so that it can be diagnosed.
	console.error(error);

	return shouldKeepServerPage(error) ? new Promise<never>(() => undefined) : undefined;
};
