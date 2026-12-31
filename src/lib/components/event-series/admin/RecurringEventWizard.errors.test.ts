import { render, screen, fireEvent, waitFor } from '@testing-library/svelte';
import { describe, it, expect, vi, beforeAll } from 'vitest';
import { QueryClient } from '@tanstack/svelte-query';
import QueryClientTestWrapper from '$lib/test-utils/QueryClientTestWrapper.svelte';
import type { OrganizationRetrieveSchema, CitySchema } from '$lib/api/generated/types.gen';
import RecurringEventWizard from './RecurringEventWizard.svelte';

vi.mock('$app/navigation', () => ({ goto: vi.fn() }));
vi.mock('svelte-sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
const series = vi.hoisted(() => ({ createRecurringSeries: vi.fn() }));
vi.mock('./series-requests', () => series);
vi.mock('$lib/components/forms/MarkdownEditor.svelte', async () => ({
	default: (await import('$lib/test-utils/MarkdownEditorStub.svelte')).default
}));

beforeAll(() => {
	Element.prototype.scrollIntoView = vi.fn();
	window.scrollTo = vi.fn();
});

describe('RecurringEventWizard: a refused create (be#1996)', () => {
	it('goes back to the event step and shows the error at the field and in the banner', async () => {
		series.createRecurringSeries.mockImplementation(
			async ({ toError }: { toError: (payload: unknown) => Error }) => {
				throw toError({ errors: { check_in_ends_at: ['Ends too early.'] } });
			}
		);
		render(QueryClientTestWrapper, {
			props: {
				client: new QueryClient({ defaultOptions: { mutations: { retry: false } } }),
				component: RecurringEventWizard,
				componentProps: {
					organization: { id: 'o1', slug: 'acme', name: 'Acme' } as OrganizationRetrieveSchema,
					userCity: null,
					orgCity: { id: 1, name: 'Vienna' } as CitySchema,
					canEditEventSeries: true
				}
			}
		});
		const fill = (id: string, value: string) =>
			fireEvent.input(document.getElementById(id) as HTMLInputElement, { target: { value } });
		await fill('event-name', 'Game night');
		await fill('event-start', '2030-06-01T18:00');
		await fill('event-end', '2030-06-01T22:00');
		await fireEvent.click(screen.getByRole('checkbox', { name: /ticket/i }));
		await fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
		await fireEvent.click(await screen.findByRole('button', { name: 'Create series' }));

		await waitFor(() =>
			expect(document.getElementById('check-in-ends-error')).toHaveTextContent('Ends too early.')
		);
		const banner = screen
			.getAllByRole('alert')
			.find((alert) => alert.getAttribute('aria-live') === 'assertive');
		expect(banner).toHaveTextContent('Ends too early.');
	});
});

describe('RecurringEventWizard: checkboxes (#1610)', () => {
	it('stays on the event step while a row is blank, then sends the list', async () => {
		let sent: unknown;
		series.createRecurringSeries.mockImplementation(async ({ body }: { body: unknown }) => {
			sent = body;
			return { id: 's1' };
		});
		render(QueryClientTestWrapper, {
			props: {
				client: new QueryClient({ defaultOptions: { mutations: { retry: false } } }),
				component: RecurringEventWizard,
				componentProps: {
					organization: { id: 'o1', slug: 'acme', name: 'Acme' } as OrganizationRetrieveSchema,
					userCity: null,
					orgCity: { id: 1, name: 'Vienna' } as CitySchema,
					canEditEventSeries: true
				}
			}
		});
		const fill = (id: string, value: string) =>
			fireEvent.input(document.getElementById(id) as HTMLInputElement, { target: { value } });
		await fill('event-name', 'Game night');
		await fill('event-start', '2030-06-01T18:00');
		await fill('event-end', '2030-06-01T22:00');
		await fireEvent.click(screen.getByRole('button', { name: 'Add checkbox' }));
		await fireEvent.click(screen.getByRole('button', { name: 'Continue' }));

		expect(screen.queryByRole('button', { name: 'Create series' })).toBeNull();
		expect(screen.getByText('Enter a text or remove this checkbox.')).toBeInTheDocument();

		await fireEvent.input(screen.getByRole('textbox', { name: 'Text of checkbox 1' }), {
			target: { value: 'Rules' }
		});
		await fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
		await fireEvent.click(await screen.findByRole('button', { name: 'Create series' }));

		await waitFor(() => expect(sent).toBeDefined());
		expect(sent).toMatchObject({ event: { checkboxes: [{ text: 'Rules', required: true }] } });
	});
});
