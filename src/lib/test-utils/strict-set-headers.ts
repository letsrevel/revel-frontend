import { vi } from 'vitest';

/**
 * `setHeaders` as SvelteKit behaves: it throws when a header is set a second time
 * in one request. Share one between an action and the load of a native POST.
 */
export function strictSetHeaders() {
	const headers: Record<string, string> = {};
	const setHeaders = vi.fn((next: Record<string, string>) => {
		for (const [name, value] of Object.entries(next)) {
			const key = name.toLowerCase();
			if (key in headers) throw new Error(`"${name}" header is already set`);
			headers[key] = value;
		}
	});
	return { headers, setHeaders };
}
