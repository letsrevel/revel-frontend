import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi } from 'vitest';
import { QueryClient } from '@tanstack/svelte-query';
import * as m from '$lib/paraglide/messages.js';
import { eventpublicdiscoveryListEvents } from '$lib/api';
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
		reload:
			id === 's-fail'
				? vi.fn().mockRejectedValue(new Error('down'))
				: vi.fn().mockResolvedValue({ entries: faqBySeries[id] ?? [], etag: null })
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
	it('does not render the past-occurrences section on the FAQ tab', async () => {
		const user = userEvent.setup();
		setup({ canManageRecurring: true, canEditEventSeries: true });
		await user.click(screen.getByRole('button', { name: 'FAQ' }));
		expect(document.getElementById('past-heading')).toBeNull();
		await user.click(screen.getByRole('button', { name: /Past/ }));
		expect(document.getElementById('past-heading')).not.toBeNull();
	});

	it('blocks the FAQ editor when the server FAQ read failed', async () => {
		const user = userEvent.setup();
		pageData.value = {
			organization: { slug: 'acme', visibility: 'public', is_stripe_connected: false },
			canManageRecurring: true,
			canEditEventSeries: true
		};
		render(QueryClientTestWrapper, {
			props: {
				client: new QueryClient({ defaultOptions: { queries: { retry: false } } }),
				component: Page,
				componentProps: {
					data: {
						seriesId: 's-fail',
						series: { ...SERIES, id: 's-fail' },
						drift: { stale_occurrences: [] },
						upcoming: [],
						faq: null,
						faqEtag: null
					}
				}
			}
		});
		// The mount reload of this series fails too, so the editor stays blocked.
		await user.click(screen.getByRole('button', { name: 'FAQ' }));
		expect(screen.getByTestId('series-faq-load-failed')).toBeInTheDocument();
		expect(screen.getByRole('button', { name: 'Save FAQ' })).toBeDisabled();
	});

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

const FAILURES = [
	['no response', { data: undefined, error: {}, response: undefined }],
	['500', { data: undefined, error: { detail: 'boom' }, response: { ok: false, status: 500 } }],
	['403', { data: undefined, error: { detail: 'no' }, response: { ok: false, status: 403 } }],
	['neither data nor error', { data: undefined, error: undefined }]
] as const;

describe('series admin page: failed past occurrences (#1592)', () => {
	it.each(FAILURES)('%s: shows the error, and retry loads the list', async (_, failure) => {
		const user = userEvent.setup();
		vi.mocked(eventpublicdiscoveryListEvents).mockResolvedValue(failure as never);
		setup({ canManageRecurring: true, canEditEventSeries: true });
		await user.click(screen.getByRole('button', { name: /Past/ }));

		expect(await screen.findByText(m['seriesAdminPage.pastLoadFailed']())).toBeInTheDocument();
		expect(screen.queryByText(m['seriesAdminPage.noPastOccurrences']())).toBeNull();

		vi.mocked(eventpublicdiscoveryListEvents).mockResolvedValue({
			data: { results: [] }
		} as never);
		await user.click(screen.getByRole('button', { name: m['seriesPass.retry']() }));

		// An answer with no events is a success: now the empty text is true.
		expect(await screen.findByText(m['seriesAdminPage.noPastOccurrences']())).toBeInTheDocument();
		expect(screen.queryByText(m['seriesAdminPage.pastLoadFailed']())).toBeNull();
	});
});
