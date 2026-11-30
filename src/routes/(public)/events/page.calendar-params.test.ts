import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { QueryClient } from '@tanstack/svelte-query';
import QueryClientTestWrapper from '$lib/test-utils/QueryClientTestWrapper.svelte';
import type { PageData } from './$types';

const h = vi.hoisted(() => ({
	goto: vi.fn(),
	store: { ref: null as null | { set: (v: unknown) => void } }
}));

vi.mock('$app/navigation', () => ({ goto: h.goto }));
vi.mock('$app/paths', () => ({ resolve: (p: string) => (p.includes('events') ? '/events' : p) }));
vi.mock('$app/stores', async () => {
	const { writable } = await import('svelte/store');
	const store = writable({ url: new URL('http://localhost/events'), data: {} });
	h.store.ref = store;
	return { page: store };
});
vi.mock('$lib/api/generated/sdk.gen', () => ({
	eventpublicdiscoveryCalendarEvents: vi.fn().mockResolvedValue({ data: [] })
}));
vi.mock('$lib/seo', () => ({ SeoHead: () => undefined }));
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

const CALENDAR_URL =
	'http://localhost/events?viewMode=calendar&view=week&year=2026&month=7&week=28&order_by=-start&utm_source=news';

function renderPage() {
	render(QueryClientTestWrapper, {
		props: {
			client: new QueryClient({ defaultOptions: { queries: { retry: false } } }),
			component: Page,
			componentProps: {
				data: {
					events: [],
					totalCount: 0,
					page: 1,
					pageSize: 20,
					error: null,
					tenant: null,
					seo: {}
				} as unknown as PageData
			}
		}
	});
}

function lastTarget(): URL {
	const href = h.goto.mock.calls.at(-1)?.[0] as string;
	return new URL(href, 'http://localhost');
}

describe('Browse Events calendar params (#1322, #1281)', () => {
	beforeEach(() => {
		h.goto.mockClear();
		h.store.ref?.set({ url: new URL(CALENDAR_URL), data: {} });
	});

	it('keeps the calendar view when a filter changes', async () => {
		renderPage();
		await userEvent.click(screen.getByRole('button', { name: 'stub-change-filter' }));
		const t = lastTarget();
		expect(t.searchParams.get('event_type')).toBe('conference');
		expect(t.searchParams.get('viewMode')).toBe('calendar');
		expect(t.searchParams.get('view')).toBe('week');
		expect(t.searchParams.get('year')).toBe('2026');
		expect(t.searchParams.get('month')).toBe('7');
		expect(t.searchParams.get('week')).toBe('28');
		expect(t.searchParams.get('order_by')).toBe('-start');
		expect(t.searchParams.get('utm_source')).toBe('news');
	});

	it('keeps the calendar view on "Clear all"', async () => {
		renderPage();
		await userEvent.click(screen.getByRole('button', { name: 'stub-clear-all' }));
		const t = lastTarget();
		expect(t.searchParams.get('viewMode')).toBe('calendar');
		expect(t.searchParams.get('view')).toBe('week');
		expect(t.searchParams.get('year')).toBe('2026');
		expect(t.searchParams.get('month')).toBe('7');
		expect(t.searchParams.get('week')).toBe('28');
		expect(t.searchParams.get('order_by')).toBe('-start');
	});

	it('adds no calendar params from a list URL', async () => {
		h.store.ref?.set({ url: new URL('http://localhost/events'), data: {} });
		renderPage();
		await userEvent.click(screen.getByRole('button', { name: 'stub-clear-all' }));
		const t = lastTarget();
		expect(t.searchParams.has('viewMode')).toBe(false);
		expect(t.searchParams.has('view')).toBe(false);
	});
});
