import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { QueryClient } from '@tanstack/svelte-query';
import QueryClientTestWrapper from '$lib/test-utils/QueryClientTestWrapper.svelte';
import type { PageData } from './$types';

const h = vi.hoisted(() => ({ goto: vi.fn() }));

vi.mock('$app/navigation', () => ({ goto: h.goto }));
vi.mock('$app/paths', () => ({ resolve: () => '/events' }));
vi.mock('$app/stores', async () => {
	const { writable } = await import('svelte/store');
	return { page: writable({ url: new URL('http://localhost/events'), data: {} }) };
});
vi.mock('$lib/seo', () => ({ SeoHead: () => undefined }));
vi.mock('$lib/api/generated/sdk.gen', () => ({
	eventpublicdiscoveryCalendarEvents: vi.fn().mockResolvedValue({ data: [] })
}));
vi.mock('$lib/components/events', () => ({ EventCard: () => undefined }));
vi.mock('$lib/components/calendar', () => ({
	CalendarView: () => undefined,
	CalendarControls: () => undefined,
	EventModal: () => undefined
}));
vi.mock('$lib/components/events/filters', async () => ({
	EventFilters: (await import('./test-stubs/FiltersStub.svelte')).default,
	MobileFilterSheet: () => undefined
}));

import Page from './+page.svelte';

function renderPage(personaTag: string | null): void {
	const data = {
		events: [],
		totalCount: 0,
		page: 1,
		pageSize: 20,
		error: null,
		tenant: null,
		seo: {},
		personaTag
	} as unknown as PageData;
	render(QueryClientTestWrapper, {
		props: {
			client: new QueryClient({ defaultOptions: { queries: { retry: false } } }),
			component: Page,
			componentProps: { data }
		}
	});
}

const click = (name: string) => userEvent.click(screen.getByRole('button', { name }));

describe('events listing: clearing the demo persona pre-filter', () => {
	beforeEach(() => {
		h.goto.mockClear();
		document.cookie = 'demo_persona_cleared=; path=/; max-age=0';
	});

	it.each(['stub-clear-all', 'stub-remove-tags'])(
		'remembers the dismissal and reloads on %s',
		async (button) => {
			renderPage('larp');
			await click(button);
			expect(document.cookie).toContain('demo_persona_cleared=larp');
			expect(h.goto.mock.calls.at(-1)?.[1]).toMatchObject({ invalidateAll: true });
		}
	);

	it.each(['stub-clear-all', 'stub-remove-tags'])(
		'does neither without a persona on %s',
		async (button) => {
			renderPage(null);
			await click(button);
			expect(document.cookie).not.toContain('demo_persona_cleared');
			expect(h.goto.mock.calls.at(-1)?.[1]).toMatchObject({ invalidateAll: false });
		}
	);
});
