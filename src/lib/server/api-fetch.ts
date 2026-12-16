import { getRequestEvent } from '$app/server';
import { client } from '$lib/api/client';

/**
 * Server-side default `fetch` for the generated API client (#1498).
 *
 * An SDK call in server code that does not pass `fetch: event.fetch` used the
 * global fetch: it skipped `handleFetch`, so it went out over the public API
 * URL instead of INTERNAL_API_URL and the backend saw this server's IP, not the
 * visitor's (no X-Real-IP, no tenant Origin, no request id).
 *
 * This default uses the current request's `event.fetch` (found through
 * `getRequestEvent()`, which works across `await` on Node via
 * AsyncLocalStorage), so every server-side SDK call goes through `handleFetch`.
 * Outside a request (startup, background timers) it falls back to the global
 * fetch. An explicit `fetch` option on a call still wins.
 */
export const requestScopedFetch: typeof fetch = (input, init) => {
	let eventFetch: typeof fetch | undefined;
	try {
		eventFetch = getRequestEvent().fetch;
	} catch {
		// Not inside a request: no event to route through.
	}
	return (eventFetch ?? globalThis.fetch)(input, init);
};

/** Make `requestScopedFetch` the client's default fetch. Server only. */
export function installRequestScopedFetch(apiClient: {
	setConfig: (config: { fetch: typeof fetch }) => unknown;
}): void {
	apiClient.setConfig({ fetch: requestScopedFetch });
}

// Installed on import: hooks.server.ts imports this module at server start.
installRequestScopedFetch(client);
