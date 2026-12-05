import { render, screen, waitFor } from '@testing-library/svelte';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { QueryClient } from '@tanstack/svelte-query';
import QueryClientTestWrapper from '$lib/test-utils/QueryClientTestWrapper.svelte';
import Page from './+page.svelte';

vi.mock('$app/paths', () => ({
	resolve: (p: string, params: Record<string, string> = {}) =>
		p.replace('[slug]', params.slug ?? '').replace('[id]', params.id ?? '')
}));
vi.mock('$lib/stores/auth.svelte', () => ({ authStore: { accessToken: 'tok' } }));
vi.mock('svelte-sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock('$lib/api/generated/sdk.gen', () => ({
	organizationadminwebhooksGetDestinationDetail: vi.fn(),
	organizationadminwebhooksListEventTypes: vi.fn(),
	organizationadminwebhooksGetAttendeeNamesTerms: vi.fn(),
	organizationadminwebhooksUpdateDestination: vi.fn()
}));
import * as sdk from '$lib/api/generated/sdk.gen';

const detail = vi.mocked(sdk.organizationadminwebhooksGetDestinationDetail);
const eventTypes = vi.mocked(sdk.organizationadminwebhooksListEventTypes);
const terms = vi.mocked(sdk.organizationadminwebhooksGetAttendeeNamesTerms);

const stored = {
	id: 'd1',
	name: 'Ops channel',
	provider: 'slack',
	enabled: true,
	event_types: ['ticket.sold'],
	include_attendee_names: false,
	created_at: '2026-01-01T00:00:00Z',
	updated_at: '2026-01-01T00:00:00Z'
};

function setup(): QueryClient {
	const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
	render(QueryClientTestWrapper, {
		props: {
			client,
			component: Page,
			componentProps: {
				data: { organization: { id: 'o1', slug: 'acme', name: 'Acme' }, destinationId: 'd1' }
			}
		}
	});
	return client;
}

beforeEach(() => {
	vi.clearAllMocks();
	eventTypes.mockResolvedValue({ data: ['ticket.sold'] } as never);
	terms.mockResolvedValue({ data: { version: 'v1', available: true } } as never);
});

describe('webhooks edit page', () => {
	it('renders the edit form for a supported provider', async () => {
		detail.mockResolvedValue({ data: stored } as never);
		setup();
		expect(await screen.findByRole('button', { name: 'Save changes' })).toBeTruthy();
	});

	it('shows a read-only state, not a Discord form, for an unsupported provider', async () => {
		detail.mockResolvedValue({ data: { ...stored, provider: 'generic' } } as never);
		setup();
		expect(await screen.findByTestId('unsupported-provider')).toBeTruthy();
		expect(screen.queryByRole('button', { name: 'Save changes' })).toBeNull();
		expect(screen.queryByLabelText(/Webhook URL/)).toBeNull();
	});

	it('shows not found for a 404', async () => {
		detail.mockResolvedValue({ error: { detail: 'x' }, response: { status: 404 } } as never);
		setup();
		expect(await screen.findByText('Destination not found')).toBeTruthy();
	});

	it('shows not found, not a retry alert, for an id the API rejects with 422', async () => {
		detail.mockResolvedValue({ error: { detail: [] }, response: { status: 422 } } as never);
		setup();
		expect(await screen.findByText('Destination not found')).toBeTruthy();
		expect(screen.queryByTestId('webhooks-load-error')).toBeNull();
	});

	it('keeps the form when a background refetch fails', async () => {
		detail.mockResolvedValueOnce({ data: stored } as never);
		const client = setup();
		await screen.findByRole('button', { name: 'Save changes' });
		detail.mockResolvedValue({ error: { detail: 'boom' }, response: { status: 500 } } as never);
		await client.invalidateQueries({ queryKey: ['organization', 'acme', 'webhooks'] });
		await waitFor(() => expect(detail).toHaveBeenCalledTimes(2));
		expect(screen.queryByTestId('webhooks-load-error')).toBeNull();
		expect(screen.getByRole('button', { name: 'Save changes' })).toBeTruthy();
	});

	it('keeps the form when the event-types background refetch fails', async () => {
		detail.mockResolvedValue({ data: stored } as never);
		const client = setup();
		await screen.findByRole('button', { name: 'Save changes' });
		eventTypes.mockResolvedValue({ error: { detail: 'boom' }, response: { status: 500 } } as never);
		await client.invalidateQueries({ queryKey: ['organization', 'acme', 'webhooks'] });
		await waitFor(() => expect(eventTypes).toHaveBeenCalledTimes(2));
		expect(screen.queryByTestId('webhooks-load-error')).toBeNull();
		expect(screen.getByRole('button', { name: 'Save changes' })).toBeTruthy();
	});

	it('shows a load error for other failures', async () => {
		detail.mockResolvedValue({ error: { detail: 'boom' }, response: { status: 500 } } as never);
		setup();
		expect(await screen.findByTestId('webhooks-load-error')).toBeTruthy();
	});
});
