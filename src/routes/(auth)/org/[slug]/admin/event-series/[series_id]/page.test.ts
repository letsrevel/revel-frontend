import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi } from 'vitest';
import { QueryClient } from '@tanstack/svelte-query';
import QueryClientTestWrapper from '$lib/test-utils/QueryClientTestWrapper.svelte';
import Page from './+page.svelte';

const pageData = vi.hoisted(() => ({
	value: {} as Record<string, unknown>
}));
vi.mock('$app/stores', () => ({
	page: {
		subscribe: (run: (v: unknown) => void) => {
			run({
				data: pageData.value,
				url: new URL('http://localhost/org/acme/admin/event-series/s-1')
			});
			return () => undefined;
		}
	}
}));
vi.mock('$app/navigation', () => ({ goto: vi.fn(), invalidateAll: vi.fn() }));
vi.mock('$lib/api', () => ({
	organizationadminrecurringeventsGetSeriesDetail: vi.fn(),
	organizationadminrecurringeventsGetSeriesDrift: vi.fn(),
	eventpublicdiscoveryListEvents: vi.fn()
}));
const faqBySeries = vi.hoisted(
	() =>
		({
			's-1': [{ question: 'Where?', answer: 'Here' }],
			's-2': [{ question: 'Beta?', answer: 'B' }]
		}) as Record<string, { question: string; answer: string }[]>
);
vi.mock('$lib/components/faq/series-faq-api', () => ({
	seriesFaqApi: (id: string) => ({
		save: vi.fn(),
		reload: vi.fn().mockResolvedValue({ entries: faqBySeries[id] ?? [], etag: null })
	})
}));
vi.mock('$lib/components/series-passes/admin/SeriesPassesTab.svelte', async () => ({
	default: (await import('$lib/test-utils/StubComponent.svelte')).default
}));

const SERIES = {
	id: 's-1',
	name: 'Series',
	slug: 'series',
	is_active: true,
	recurrence_rule: null,
	template_event: null,
	exdates: []
};

function setup(perms: { canManageRecurring: boolean; canEditEventSeries: boolean }) {
	pageData.value = {
		organization: { slug: 'acme', visibility: 'public', is_stripe_connected: false },
		...perms
	};
	return render(QueryClientTestWrapper, {
		props: {
			client: new QueryClient({ defaultOptions: { queries: { retry: false } } }),
			component: Page,
			componentProps: {
				data: {
					seriesId: 's-1',
					series: SERIES,
					drift: { stale_occurrences: [] },
					upcoming: [],
					faq: [{ question: 'Where?', answer: 'Here' }],
					faqEtag: '"v1"'
				}
			}
		}
	});
}

describe('series admin page: FAQ tab', () => {
	it('gates the FAQ editor on edit_event_series, not on the recurring union', () => {
		setup({ canManageRecurring: true, canEditEventSeries: false });
		expect(screen.getByLabelText(/^Question 1/, { selector: 'input' })).toBeDisabled();
	});

	it('enables the FAQ editor with edit_event_series', () => {
		setup({ canManageRecurring: true, canEditEventSeries: true });
		expect(screen.getByLabelText(/^Question 1/, { selector: 'input' })).toBeEnabled();
	});

	it('keeps the editor mounted across tab switches so unsaved edits survive', async () => {
		const user = userEvent.setup();
		setup({ canManageRecurring: true, canEditEventSeries: true });
		const faqTab = () => screen.getByRole('button', { name: 'FAQ' });
		await user.click(faqTab());
		const input = screen.getByLabelText(/^Question 1/, { selector: 'input' });
		await user.clear(input);
		await user.type(input, 'Edited?');
		await user.click(screen.getByRole('button', { name: /Upcoming/ }));
		expect(screen.getByTestId('series-faq-panel')).toHaveAttribute('hidden');
		await user.click(faqTab());
		expect(screen.getByLabelText(/^Question 1/, { selector: 'input' })).toHaveValue('Edited?');
	});

	it('remounts the FAQ editor when the series changes (no stale entries)', async () => {
		pageData.value = {
			organization: { slug: 'acme', visibility: 'public', is_stripe_connected: false },
			canManageRecurring: true,
			canEditEventSeries: true
		};
		const dataFor = (id: string, question: string) => ({
			seriesId: id,
			series: { ...SERIES, id },
			drift: { stale_occurrences: [] },
			upcoming: [],
			faq: [{ question, answer: 'x' }],
			faqEtag: '"v1"'
		});
		const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
		const { rerender } = render(QueryClientTestWrapper, {
			props: { client, component: Page, componentProps: { data: dataFor('s-1', 'Alpha?') } }
		});
		expect(screen.getByLabelText(/^Question 1/, { selector: 'input' })).toHaveValue('Alpha?');
		await rerender({
			client,
			component: Page,
			componentProps: { data: dataFor('s-2', 'Beta?') }
		});
		expect(screen.getByLabelText(/^Question 1/, { selector: 'input' })).toHaveValue('Beta?');
	});
});
