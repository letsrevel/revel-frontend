import { render, screen, fireEvent } from '@testing-library/svelte';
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
vi.mock('$lib/components/events/admin/EventEditor.svelte', async () => ({
	default: (await import('$lib/test-utils/StubComponent.svelte')).default
}));
// The list card has its own tests; this one only needs its Close action.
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

describe('close confirmation warns about a live listing (#1597)', () => {
	it.each([
		['events list', ListPage, { events: [event] }],
		['edit page', EditPage, { event, isOwner: false }]
	])('on the %s', async (_name, component, data) => {
		mount(component, data);
		await fireEvent.click(screen.getByRole('button', { name: /^Close/ }));
		const dialog = await screen.findByTestId('confirm-dialog');
		expect(dialog).toHaveTextContent('stops the ticket sales on Eventbrite');
	});
});
