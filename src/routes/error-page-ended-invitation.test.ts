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

const endedInvitation = { eventId: 'event-1', turnstileSiteKey: null };

function renderError(status: number, extra: Record<string, unknown> = {}): void {
	pageStore.set({
		status,
		error: { message: 'Gone', ...extra },
		url: new URL('http://localhost/events/x'),
		// Bare embed: the site chrome is not the subject here.
		data: { embed: true }
	});
	render(ErrorPage);
}

const button = () => screen.queryByRole('button', { name: 'Change your answer' });

// #1597: only the 410 of an event's invitation link carries the data.
describe('+error.svelte — ended invitation link', () => {
	it('offers to change the answer when the 410 carries the data', () => {
		renderError(410, { endedInvitation });

		expect(button()).toBeInTheDocument();
	});

	it('does not offer it on another 410', () => {
		renderError(410);

		expect(button()).not.toBeInTheDocument();
	});

	it('does not offer it on another status', () => {
		renderError(404, { endedInvitation });

		expect(button()).not.toBeInTheDocument();
	});
});
