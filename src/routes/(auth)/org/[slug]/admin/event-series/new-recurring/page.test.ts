import { render, screen, fireEvent } from '@testing-library/svelte';
import { describe, it, expect, vi } from 'vitest';
import { readable } from 'svelte/store';
import { QueryClient } from '@tanstack/svelte-query';
import QueryClientTestWrapper from '$lib/test-utils/QueryClientTestWrapper.svelte';
import Page from './+page.svelte';

const organization = vi.hoisted(() => ({ id: 'o1', slug: 'acme', name: 'Acme' }));
vi.mock('$app/stores', () => ({ page: readable({ data: { organization } }) }));
vi.mock('$app/navigation', () => ({ goto: vi.fn() }));
vi.mock('$lib/components/forms/MarkdownEditor.svelte', async () => ({
	default: (await import('$lib/test-utils/MarkdownEditorStub.svelte')).default
}));

describe('new recurring event page: tag input', () => {
	it.each([true, false])('follows the edit_event_series permission (%s)', async (allowed) => {
		render(QueryClientTestWrapper, {
			props: {
				client: new QueryClient(),
				component: Page,
				componentProps: {
					data: {
						organization,
						userCity: null,
						orgCity: null,
						questionnaires: [],
						canEditEventSeries: allowed
					}
				}
			}
		});
		await fireEvent.click(screen.getByRole('button', { name: 'Advanced' }));
		expect(screen.queryAllByRole('combobox', { name: 'Tags' })).toHaveLength(allowed ? 1 : 0);
	});
});
