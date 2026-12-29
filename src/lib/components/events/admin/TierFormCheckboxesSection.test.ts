import { render, screen, waitFor } from '@testing-library/svelte';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { QueryClient } from '@tanstack/svelte-query';
import * as m from '$lib/paraglide/messages.js';
import QueryClientTestWrapper from '$lib/test-utils/QueryClientTestWrapper.svelte';
import TierFormCheckboxesSection from './TierFormCheckboxesSection.svelte';
import { eventintegrationsListListings } from '$lib/api/generated/sdk.gen';

vi.mock('$lib/api/generated/sdk.gen', () => ({ eventintegrationsListListings: vi.fn() }));
vi.mock('$lib/stores/auth.svelte', () => ({ authStore: { accessToken: 'token' } }));

type Result = Awaited<ReturnType<typeof eventintegrationsListListings>>;

function renderSection(reply: unknown) {
	vi.mocked(eventintegrationsListListings).mockResolvedValue(reply as Result);
	const client = new QueryClient();
	render(QueryClientTestWrapper, {
		props: {
			client,
			component: TierFormCheckboxesSection,
			componentProps: { rows: [], eventId: 'e7' }
		}
	});
	return client;
}

const settled = (client: QueryClient) =>
	waitFor(() => expect(client.getQueryCache().getAll()[0]?.state.status).toMatch(/success|error/));
const hint = () => screen.queryByText(m['checkboxes.adminListingHint']());

describe('listing hint of the checkboxes', () => {
	beforeEach(() => vi.mocked(eventintegrationsListListings).mockReset());

	it('shows with an active connection', async () => {
		renderSection({ data: [{ connection_status: 'active' }] });
		await waitFor(() => expect(hint()).toBeInTheDocument());
		expect(eventintegrationsListListings).toHaveBeenCalledWith({ path: { event_id: 'e7' } });
	});

	it.each([
		['no active connection', { data: [{ connection_status: 'revoked' }] }],
		['an error', { error: {} }]
	])('stays off with %s', async (_name, reply) => {
		const client = renderSection(reply);
		await settled(client);
		expect(hint()).toBeNull();
	});
});
