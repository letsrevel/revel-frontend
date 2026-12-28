import { render, screen, fireEvent } from '@testing-library/svelte';
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest';
import { QueryClient } from '@tanstack/svelte-query';
import QueryClientTestWrapper from '$lib/test-utils/QueryClientTestWrapper.svelte';
import {
	eventintegrationsListListings,
	eventpublicdetailsListResources,
	questionnaireListOrgQuestionnaires
} from '$lib/api/generated/sdk.gen';
import { authStore } from '$lib/stores/auth.svelte';
import EventEditor from './EventEditor.svelte';

// The real sections: this checks the values that the editor passes down (#1597).
vi.mock('$app/navigation', () => ({ goto: vi.fn(), invalidateAll: vi.fn() }));
vi.mock('$lib/api/generated/sdk.gen', async (importOriginal) => ({
	...(await importOriginal<typeof import('$lib/api/generated/sdk.gen')>()),
	eventintegrationsListListings: vi.fn(),
	eventpublicdetailsListResources: vi.fn(),
	questionnaireListOrgQuestionnaires: vi.fn()
}));

const event = {
	id: 'e1',
	slug: 'party',
	name: 'Party',
	status: 'open',
	event_type: 'public',
	visibility: 'public',
	requires_ticket: true,
	start: '2030-06-01T18:00:00Z',
	end: '2030-06-01T23:00:00Z',
	city: { id: 1, name: 'Vienna' },
	tags: []
};

beforeAll(() => {
	Element.prototype.scrollIntoView = vi.fn();
});

beforeEach(() => {
	vi.clearAllMocks();
	// The questionnaires load only with a token.
	authStore.setAccessToken('token-1');
	vi.mocked(eventpublicdetailsListResources).mockResolvedValue({ data: { results: [] } } as never);
	vi.mocked(questionnaireListOrgQuestionnaires).mockResolvedValue({
		data: { results: [] }
	} as never);
	vi.mocked(eventintegrationsListListings).mockResolvedValue({
		data: [
			{
				provider: 'eventbrite',
				display_name: 'Eventbrite',
				connection_status: 'active',
				link: { remote_status: 'live', sync_state: 'in_sync', sync_report: [], tiers: [] }
			}
		]
	} as never);
});

afterEach(() => authStore.resetForSwap());

describe('EventEditor outside sale', () => {
	it('warns when an unsaved access change stops the sale, and not before', async () => {
		const { container } = render(QueryClientTestWrapper, {
			props: {
				client: new QueryClient(),
				component: EventEditor as never,
				componentProps: {
					organization: { id: 'o1', slug: 'acme', name: 'Acme' },
					existingEvent: event
				}
			}
		});
		const invitedOnly = container.querySelector<HTMLInputElement>(
			'input[name="event_type"][value="private"]'
		);
		expect(invitedOnly).not.toBeNull();
		expect(screen.queryByText(/stops the ticket sales/)).toBeNull();

		await fireEvent.click(invitedOnly as HTMLInputElement);
		expect(await screen.findByText(/stops the ticket sales on Eventbrite/)).toBeInTheDocument();
	});
});
