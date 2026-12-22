import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NavigationEvent } from '@sveltejs/kit';
import { handleError, init } from './hooks.client';

const SERVER_PAGE = '<div><main><h1>Club</h1></main><script></script></div>';
const EMPTY_SHELL = '<div><script></script></div>';

/** What Vite's preload helper does before it throws the same error again. */
function failChunk(): Error {
	const error = new TypeError('chunk failed');
	window.dispatchEvent(Object.assign(new Event('vite:preloadError'), { payload: error }));
	return error;
}

/** `held` when the hook never settles, which stops SvelteKit's hydration. */
async function outcome(error: unknown): Promise<'held' | 'released'> {
	const result = handleError({
		error,
		event: {} as NavigationEvent,
		status: 500,
		message: 'Internal Error'
	});
	return Promise.race([
		Promise.resolve(result).then(() => 'released' as const),
		new Promise<'held'>((resolve) => setTimeout(() => resolve('held'), 10))
	]);
}

describe('client handleError (#1558)', () => {
	const log = vi.spyOn(console, 'error');

	beforeAll(() => init());
	beforeEach(() => {
		log.mockReset();
		document.body.innerHTML = SERVER_PAGE;
	});
	afterEach(() => {
		delete document.body.dataset.hydrated;
		document.body.innerHTML = '';
	});

	it('stops hydration when a chunk fails on a server-rendered page, and logs the error', async () => {
		const error = failChunk();
		expect(await outcome(error)).toBe('held');
		expect(log).toHaveBeenCalledWith(error);
	});

	it('lets SvelteKit show the error page for an error that is not a chunk failure', async () => {
		failChunk();
		const error = new TypeError('chunk failed');
		expect(await outcome(error)).toBe('released');
		expect(log).toHaveBeenCalledWith(error);
	});

	it('lets SvelteKit show the error page when a chunk fails after hydration', async () => {
		document.body.dataset.hydrated = 'true';
		expect(await outcome(failChunk())).toBe('released');
	});

	it('lets SvelteKit show the error page when the server rendered nothing (ssr = false)', async () => {
		document.body.innerHTML = EMPTY_SHELL;
		expect(await outcome(failChunk())).toBe('released');
	});

	it.each([undefined, null, 'text'])(
		'accepts a thrown value that is not an object: %s',
		async (v) => {
			expect(await outcome(v)).toBe('released');
		}
	);
});
