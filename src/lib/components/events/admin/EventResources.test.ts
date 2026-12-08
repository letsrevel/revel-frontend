import { render, screen, waitFor } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { QueryClient } from '@tanstack/svelte-query';
import QueryClientTestWrapper from '$lib/test-utils/QueryClientTestWrapper.svelte';

const list = vi.hoisted(() => vi.fn());
vi.mock('$lib/api/client', () => ({ client: {} }));
vi.mock('$lib/api/generated/sdk.gen', () => ({
	organizationadminresourcesListResources: list
}));
vi.mock('$lib/stores/auth.svelte', () => ({ authStore: { accessToken: 'tok' } }));
vi.mock('$lib/components/resources/ResourceModal.svelte', async () => ({
	default: (await import('./ResourceModalStub.test.svelte')).default
}));

import EventResources from './EventResources.svelte';

function renderIt(props: Record<string, unknown>) {
	const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
	render(QueryClientTestWrapper, {
		props: {
			client,
			component: EventResources,
			componentProps: { organizationSlug: 'acme', ...props }
		}
	});
	return client;
}

beforeEach(() => {
	list.mockReset().mockResolvedValue({ data: { results: [] } });
});

describe('EventResources add resource', () => {
	it('opens the modal with the event preselected', async () => {
		renderIt({ eventId: 'ev1', organizationId: 'org1' });
		await userEvent.click(await screen.findByRole('button', { name: 'Add resource' }));
		expect(screen.getByTestId('preselected')).toHaveTextContent('ev1');
	});

	it('reports the new id, refetches the list and returns focus to the button', async () => {
		const onResourceCreated = vi.fn();
		const client = renderIt({ eventId: 'ev1', organizationId: 'org1', onResourceCreated });
		const invalidate = vi.spyOn(client, 'invalidateQueries');
		const add = await screen.findByRole('button', { name: 'Add resource' });
		await userEvent.click(add);
		await userEvent.click(screen.getByRole('button', { name: 'finish' }));

		await waitFor(() => expect(onResourceCreated).toHaveBeenCalledWith('new-res'));
		expect(invalidate).toHaveBeenCalledWith({
			queryKey: ['organization-resources-for-event', 'acme', 'ev1']
		});
		await waitFor(() => expect(screen.queryByTestId('preselected')).toBeNull());
		await waitFor(() => expect(add).toHaveFocus());
	});

	it('does not adopt a resource that was created without this event', async () => {
		const onResourceCreated = vi.fn();
		const client = renderIt({ eventId: 'ev1', organizationId: 'org1', onResourceCreated });
		const invalidate = vi.spyOn(client, 'invalidateQueries');
		await userEvent.click(await screen.findByRole('button', { name: 'Add resource' }));
		await userEvent.click(screen.getByRole('button', { name: 'finish unlinked' }));

		await waitFor(() => expect(screen.queryByTestId('preselected')).toBeNull());
		expect(invalidate).toHaveBeenCalledWith({
			queryKey: ['organization-resources-for-event', 'acme', 'ev1']
		});
		expect(onResourceCreated).not.toHaveBeenCalled();
	});

	it('hides the button without an event id', async () => {
		renderIt({ eventId: null, organizationId: 'org1' });
		await waitFor(() => expect(list).toHaveBeenCalled());
		expect(screen.queryByRole('button', { name: 'Add resource' })).toBeNull();
	});
});
