import { render, screen, fireEvent, waitFor } from '@testing-library/svelte';
import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';
import { QueryClient } from '@tanstack/svelte-query';
import { goto } from '$app/navigation';
import { toast } from 'svelte-sonner';
import QueryClientTestWrapper from '$lib/test-utils/QueryClientTestWrapper.svelte';
import type { OrganizationRetrieveSchema, CitySchema } from '$lib/api/generated/types.gen';
import RecurringEventWizard from './RecurringEventWizard.svelte';

const sdk = vi.hoisted(() => ({ addTags: vi.fn(), create: vi.fn() }));
vi.mock('$lib/api/generated/sdk.gen', async (importOriginal) => ({
	...(await importOriginal<typeof import('$lib/api/generated/sdk.gen')>()),
	eventseriesadminAddTags: sdk.addTags,
	organizationadminrecurringeventsCreateRecurringEvent: sdk.create,
	tagListTags: vi.fn().mockResolvedValue({ data: { results: [] } })
}));
vi.mock('$app/navigation', () => ({ goto: vi.fn() }));
vi.mock('svelte-sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('$lib/components/forms/MarkdownEditor.svelte', async () => ({
	default: (await import('$lib/test-utils/MarkdownEditorStub.svelte')).default
}));

beforeAll(() => {
	Element.prototype.scrollIntoView = vi.fn();
	window.scrollTo = vi.fn();
});

beforeEach(() => {
	vi.clearAllMocks();
	sdk.create.mockResolvedValue({ data: { id: 'series-9' } });
	sdk.addTags.mockResolvedValue({ data: [] });
});

/** Fills the event step, opens the advanced section. */
async function openWizard(canEditEventSeries: boolean): Promise<void> {
	render(QueryClientTestWrapper, {
		props: {
			client: new QueryClient({ defaultOptions: { mutations: { retry: false } } }),
			component: RecurringEventWizard,
			componentProps: {
				organization: { id: 'o1', slug: 'acme', name: 'Acme' } as OrganizationRetrieveSchema,
				userCity: null,
				orgCity: { id: 1, name: 'Vienna' } as CitySchema,
				canEditEventSeries
			}
		}
	});
	const fill = (label: RegExp, value: string) =>
		fireEvent.input(screen.getByLabelText(label), { target: { value } });
	await fill(/^Event Name/, 'Game night');
	await fill(/^Start Date/, '2030-06-01T18:00');
	await fill(/^End Date/, '2030-06-01T22:00');
	await fireEvent.click(screen.getByRole('button', { name: 'Advanced' }));
}

async function toCreateButton(): Promise<HTMLElement> {
	await fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
	return screen.findByRole('button', { name: 'Create series' });
}

/** Fills the event step, adds the tags and goes to the recurrence step. */
async function fillWizard(tags: string[]): Promise<HTMLElement> {
	await openWizard(true);
	const input = screen.getByRole('combobox', { name: 'Tags' });
	for (const tag of tags) {
		await fireEvent.input(input, { target: { value: tag } });
		await fireEvent.keyDown(input, { key: 'Enter' });
	}
	return toCreateButton();
}

const SERIES_URL = expect.stringContaining('series-9');

describe('RecurringEventWizard: tags (#1324)', () => {
	it('adds the typed tags to the new series, with the button disabled until then', async () => {
		const { promise, resolve: answer } = Promise.withResolvers<unknown>();
		sdk.addTags.mockReturnValue(promise);
		const submit = await fillWizard(['jazz', 'art']);
		await fireEvent.click(submit);

		await waitFor(() =>
			expect(sdk.addTags).toHaveBeenCalledExactlyOnceWith({
				path: { series_id: 'series-9' },
				body: { tags: ['jazz', 'art'] }
			})
		);
		expect(submit).toBeDisabled();
		expect(goto).not.toHaveBeenCalled();

		answer({ data: [] });
		await waitFor(() => expect(goto).toHaveBeenCalledOnce());
		expect(toast.success).toHaveBeenCalledOnce();
		expect(toast.error).not.toHaveBeenCalled();
	});

	it('sends no tag request without tags', async () => {
		await fireEvent.click(await fillWizard([]));

		await waitFor(() => expect(goto).toHaveBeenCalledOnce());
		expect(sdk.addTags).not.toHaveBeenCalled();
		expect(toast.error).not.toHaveBeenCalled();
	});

	it('has no tag input and sends no tag request without the series permission', async () => {
		await openWizard(false);
		expect(screen.queryByRole('combobox', { name: 'Tags' })).not.toBeInTheDocument();
		await fireEvent.click(await toCreateButton());

		await waitFor(() => expect(goto).toHaveBeenCalledOnce());
		expect(sdk.create).toHaveBeenCalledOnce();
		expect(sdk.addTags).not.toHaveBeenCalled();
		expect(toast.error).not.toHaveBeenCalled();
	});

	it.each([
		['a 403 answer', () => sdk.addTags.mockResolvedValue({ error: { detail: 'Forbidden' } })],
		['a network failure', () => sdk.addTags.mockRejectedValue(new TypeError('Failed to fetch'))]
	])('keeps the created series after %s', async (_name, arrange) => {
		arrange();
		await fireEvent.click(await fillWizard(['jazz']));

		await waitFor(() =>
			expect(toast.error).toHaveBeenCalledExactlyOnceWith(
				'Failed to save the tags. Please try again.'
			)
		);
		expect(sdk.create).toHaveBeenCalledOnce();
		expect(toast.success).toHaveBeenCalledOnce();
		expect(goto).toHaveBeenCalledExactlyOnceWith(SERIES_URL, { invalidateAll: false });
	});
});
