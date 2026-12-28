import { render, screen, fireEvent, waitFor } from '@testing-library/svelte';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { QueryClient } from '@tanstack/svelte-query';
import QueryClientTestWrapper from '$lib/test-utils/QueryClientTestWrapper.svelte';
import { eventintegrationsListListings } from '$lib/api/generated/sdk.gen';
import ListPage from './+page.svelte';
import EditPage from './[event_id]/edit/+page.svelte';

vi.mock('$app/navigation', () => ({ invalidateAll: vi.fn(), goto: vi.fn() }));
vi.mock('$app/stores', async () => {
	const { readable } = await import('svelte/store');
	return {
		page: readable({
			url: new URL('http://localhost/org/acme/admin/events'),
			data: { organization: { id: 'o1', slug: 'acme', name: 'Acme' } }
		})
	};
});
vi.mock('$lib/api/generated/sdk.gen', async (importOriginal) => ({
	...(await importOriginal<typeof import('$lib/api/generated/sdk.gen')>()),
	eventintegrationsListListings: vi.fn()
}));
// The editor and the list card have their own tests; this one only needs their status actions.
vi.mock('$lib/components/events/admin/EventEditor.svelte', async () => ({
	default: (await import('./CloseButtonStub.test.svelte')).default
}));
vi.mock('$lib/components/events/admin/AdminEventCard.svelte', async () => ({
	default: (await import('./CloseButtonStub.test.svelte')).default
}));

const event = {
	id: 'e1',
	slug: 'party',
	name: 'Party',
	status: 'open',
	event_type: 'public',
	visibility: 'public',
	organization: { id: 'o1' },
	start: '2099-06-01T18:00:00Z',
	end: '2099-06-01T23:00:00Z'
};

function mount(component: unknown, data: Record<string, unknown>) {
	return render(QueryClientTestWrapper, {
		props: {
			client: new QueryClient(),
			component: component as never,
			componentProps: { data }
		}
	});
}

beforeEach(() => {
	vi.mocked(eventintegrationsListListings).mockResolvedValue({
		data: [
			{
				provider: 'eventbrite',
				display_name: 'Eventbrite',
				connection_status: 'active',
				link: { remote_status: 'live', sync_state: 'in_sync' }
			}
		]
	} as never);
});

describe('status confirmation warns about a live listing (#1597)', () => {
	const draft = { ...event, status: 'draft', visibility: 'private' };

	it.each([
		['close, events list', ListPage, { events: [event] }, /^Close/],
		['close, edit page', EditPage, { event, isOwner: false }, /^Close/],
		['publish, events list', ListPage, { events: [draft] }, /^Publish/],
		['publish, edit page', EditPage, { event: draft, isOwner: false }, /^Publish/]
	])('%s', async (_name, component, data, name) => {
		mount(component, data);
		await fireEvent.click(screen.getAllByRole('button', { name })[0]);
		const dialog = await screen.findByTestId('confirm-dialog');
		await waitFor(() => expect(dialog).toHaveTextContent('stops the ticket sales on Eventbrite'));
	});
});
