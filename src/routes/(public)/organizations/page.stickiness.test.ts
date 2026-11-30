import { render, screen } from '@testing-library/svelte';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { PageData } from './$types';

const h = vi.hoisted(() => ({
	viewport: { current: 1000 as number | undefined }
}));

vi.mock('svelte/reactivity/window', () => ({
	innerHeight: {
		get current() {
			return h.viewport.current;
		}
	}
}));
vi.mock('$app/navigation', () => ({ goto: vi.fn() }));
vi.mock('$app/paths', () => ({ resolve: (p: string) => p }));
vi.mock('$app/stores', async () => {
	const { writable } = await import('svelte/store');
	return { page: writable({ url: new URL('http://localhost/organizations'), data: {} }) };
});
vi.mock('$lib/seo', () => ({ SeoHead: () => undefined }));
vi.mock('$lib/components/organizations', () => ({ OrganizationCard: () => undefined }));
vi.mock('$lib/components/organizations/filters', async () => ({
	OrganizationFilters: (await import('./test-stubs/FiltersStub.svelte')).default,
	MobileOrganizationFilterSheet: () => undefined
}));

import Page from './+page.svelte';

const original = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientHeight');

function mockColumnHeight(height: number): void {
	Object.defineProperty(HTMLElement.prototype, 'clientHeight', {
		configurable: true,
		get: () => height
	});
}

function renderPage(): void {
	render(Page, {
		props: {
			data: {
				organizations: [],
				totalCount: 0,
				page: 1,
				pageSize: 20,
				error: null,
				seo: {}
			} as unknown as PageData
		}
	});
}

const column = (): HTMLElement =>
	screen.getByRole('button', { name: 'stub-clear-all' }).parentElement as HTMLElement;

describe('Organizations filter column stickiness (#1281)', () => {
	beforeEach(() => {
		h.viewport.current = 1000;
	});
	afterEach(() => {
		if (original) Object.defineProperty(HTMLElement.prototype, 'clientHeight', original);
		else delete (HTMLElement.prototype as unknown as Record<string, unknown>).clientHeight;
	});

	it('is sticky when the column plus offset fits the viewport', () => {
		mockColumnHeight(800);
		h.viewport.current = 900;
		renderPage();
		expect(column().className).toContain('lg:sticky');
		expect(column().className).toContain('z-30');
	});

	it('is not sticky when the column is too tall', () => {
		mockColumnHeight(1375);
		h.viewport.current = 1313;
		renderPage();
		expect(column().className).not.toContain('lg:sticky');
		expect(column().className).toContain('z-30');
	});

	it('keeps the 96px offset at the boundary', () => {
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

	it('is not sticky before the viewport height is known', () => {
		mockColumnHeight(800);
		h.viewport.current = undefined;
		renderPage();
		expect(column().className).not.toContain('lg:sticky');
	});
});
