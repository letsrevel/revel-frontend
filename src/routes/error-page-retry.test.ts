import { render, screen } from '@testing-library/svelte';
import { writable } from 'svelte/store';
import { describe, it, expect, vi } from 'vitest';
import ErrorPage from './+error.svelte';

const pageStore = writable<Record<string, unknown>>({});
vi.mock('$app/stores', () => ({ page: { subscribe: (fn: never) => pageStore.subscribe(fn) } }));
vi.mock('$app/state', () => ({
	page: { data: { tenant: null }, url: new URL('http://localhost/events/x') }
}));
vi.mock('$app/navigation', () => ({ invalidateAll: vi.fn() }));
vi.mock('$lib/stores/auth.svelte', () => ({
	authStore: { isAuthenticated: false, accessToken: null }
}));

function renderError(status: number, url = 'http://localhost/events/x?et=a%20b&page=2'): void {
	pageStore.set({
		status,
		error: { message: 'Failed' },
		url: new URL(url),
		// Bare embed: the site chrome is not the subject here.
		data: { embed: true }
	});
	render(ErrorPage);
}

const retry = () => screen.queryByRole('link', { name: 'Try again' });

// #1622: a temporary failure can succeed a moment later.
describe('+error.svelte — try again', () => {
	it.each([503, 429])('offers a full reload of the same address on %i', (status) => {
		renderError(status);

		expect(retry()).toHaveAttribute('href', '/events/x?et=a%20b&page=2');
		expect(retry()).toHaveAttribute('data-sveltekit-reload');
	});

	it.each([
		['http://localhost/events/x', '/events/x'],
		['http://localhost/events/x?/rsvp', '/events/x'],
		['http://localhost/events/x?/rsvp&et=tok', '/events/x?et=tok'],
		['http://localhost/events/x?et=tok&%2Frsvp=', '/events/x?et=tok'],
		['http://localhost//other.example/x', '/other.example/x']
	])('turns %s into %s', (url, href) => {
		renderError(503, url);

		expect(retry()).toHaveAttribute('href', href);
	});

	it.each([403, 404, 500])('does not offer it on %i', (status) => {
		renderError(status);

		expect(retry()).not.toBeInTheDocument();
	});
});
