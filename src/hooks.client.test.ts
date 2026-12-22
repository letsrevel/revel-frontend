import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NavigationEvent } from '@sveltejs/kit';
import { handleError, init } from './hooks.client';

const SERVER_PAGE = '<div data-app-root><main><h1>Club</h1></main><script></script></div>';
const EMPTY_SHELL = '<div data-app-root><script></script></div>';

/** What Vite's preload helper does before it throws the same error again. */
function failChunk(): Error {
	const error = new TypeError('chunk failed');
	window.dispatchEvent(Object.assign(new Event('vite:preloadError'), { payload: error }));
	return error;
}

/** `held` when the hook never settles, which stops SvelteKit's hydration. */
async function outcome(
	error: unknown,
	routeId: string | null = '/(public)'
): Promise<'held' | 'released'> {
	const result = handleError({
		error,
		event: { route: { id: routeId } } as NavigationEvent,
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

	it('ignores elements that a browser extension adds next to an empty app container', async () => {
		document.body.innerHTML = EMPTY_SHELL + '<div><iframe title="extension"></iframe></div>';
		expect(await outcome(failChunk())).toBe('released');
	});

	it('lets SvelteKit show the error page on a signed-in route, where the server sends a spinner', async () => {
		expect(await outcome(failChunk(), '/(auth)/dashboard/tickets')).toBe('released');
	});

	it('lets SvelteKit show the error page on a page with a POST form', async () => {
		document.body.innerHTML =
			'<div data-app-root><main><form method="POST"><button></button></form></main></div>';
		expect(await outcome(failChunk())).toBe('released');
	});

	it('lets SvelteKit show the error page on a page with a form without a method', async () => {
		document.body.innerHTML =
			'<div data-app-root><main><form><button></button></form></main></div>';
		expect(await outcome(failChunk())).toBe('released');
	});

	it('keeps a page with a GET form, which works without JavaScript', async () => {
		document.body.innerHTML =
			'<div data-app-root><main><form method="GET"><input /></form></main></div>';
		expect(await outcome(failChunk())).toBe('held');
	});

	it('keeps a server 404, which has no route', async () => {
		expect(await outcome(failChunk(), null)).toBe('held');
	});

	it.each([undefined, null, 'text'])(
		'accepts a thrown value that is not an object: %s',
		async (v) => {
			expect(await outcome(v)).toBe('released');
		}
	);
});
