import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { QueryClient } from '@tanstack/svelte-query';
import QueryClientTestWrapper from '$lib/test-utils/QueryClientTestWrapper.svelte';
import type { PageData } from './$types';

const h = vi.hoisted(() => ({
	goto: vi.fn(),
	viewport: { current: 1000 as number | undefined },
	store: { ref: null as null | { set: (v: unknown) => void } }
}));

vi.mock('svelte/reactivity/window', () => ({
	innerHeight: {
		get current() {
			return h.viewport.current;
		}
	}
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

describe('Browse Events filter column stickiness (#1281)', () => {
	const original = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientHeight');
	function mockColumnHeight(height: number): void {
		Object.defineProperty(HTMLElement.prototype, 'clientHeight', {
			configurable: true,
			get: () => height
		});
	}
	afterEach(() => {
		if (original) Object.defineProperty(HTMLElement.prototype, 'clientHeight', original);
		else delete (HTMLElement.prototype as unknown as Record<string, unknown>).clientHeight;
		h.viewport.current = 1000;
	});
	const column = (): HTMLElement =>
		screen.getByRole('button', { name: 'stub-clear-all' }).parentElement as HTMLElement;

	beforeEach(() => {
		h.store.ref?.set({ url: new URL('http://localhost/events'), data: {} });
	});

	it('is sticky when the column plus offset fits the viewport', () => {
		mockColumnHeight(800);
		h.viewport.current = 900; // 800 + 96 <= 900
		renderPage();
		expect(column().className).toContain('lg:sticky');
		expect(column().className).toContain('z-30');
	});

	it('is not sticky when the column is too tall', () => {
		mockColumnHeight(1375);
		h.viewport.current = 1313; // the #1281 case
		renderPage();
		expect(column().className).not.toContain('lg:sticky');
		expect(column().className).toContain('z-30');
	});

	it('is not sticky before the viewport height is known', () => {
		mockColumnHeight(800);
		h.viewport.current = undefined;
		renderPage();
		expect(column().className).not.toContain('lg:sticky');
	});

	it('keeps the 96px offset: 850 + 96 > 900 is not sticky', () => {
		mockColumnHeight(850);
		h.viewport.current = 900;
		renderPage();
		expect(column().className).not.toContain('lg:sticky');
	});

	it('keeps the 96px offset: 804 + 96 = 900 is sticky', () => {
		mockColumnHeight(804);
		h.viewport.current = 900;
		renderPage();
		expect(column().className).toContain('lg:sticky');
	});

	it('is not sticky while the column is unmeasured (height 0)', () => {
		mockColumnHeight(0);
		h.viewport.current = 900;
		renderPage();
		expect(column().className).not.toContain('lg:sticky');
	});
});
