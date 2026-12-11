import { render, screen } from '@testing-library/svelte';
import { describe, it, expect, vi, beforeAll } from 'vitest';
import { QueryClient } from '@tanstack/svelte-query';
import QueryClientTestWrapper from '$lib/test-utils/QueryClientTestWrapper.svelte';
import type { EventDetailSchema, OrganizationRetrieveSchema } from '$lib/api/generated/types.gen';
import EventEditor from './EventEditor.svelte';

vi.mock('$app/navigation', () => ({ goto: vi.fn() }));
vi.mock('$lib/api/generated/sdk.gen', () => ({
	eventpublicdetailsListResources: vi.fn().mockResolvedValue({ data: { results: [] } }),
	questionnaireListOrgQuestionnaires: vi.fn().mockResolvedValue({ data: { results: [] } })
}));
vi.mock('./editor/DetailsSections.svelte', async () => ({
	default: (await import('$lib/test-utils/StubComponent.svelte')).default
}));
vi.mock('./TicketingStep.svelte', async () => ({
	default: (await import('$lib/test-utils/StubComponent.svelte')).default
}));
vi.mock('./listings/ListingsStep.svelte', async () => ({
	default: (await import('$lib/test-utils/StubComponent.svelte')).default
}));

const event = {
	id: 'e1',
	slug: 'party',
	name: 'Party',
	status: 'draft',
	requires_ticket: true,
	tags: []
} as unknown as EventDetailSchema;
const organization = { id: 'o1', slug: 'acme', name: 'Acme' } as OrganizationRetrieveSchema;

function mount(props: Record<string, unknown>) {
	return render(QueryClientTestWrapper, {
		props: {
			client: new QueryClient(),
			component: EventEditor,
			componentProps: {
				organization,
				existingEvent: event,
				previewHref: '/events/acme/party',
				...props
			}
		}
	});
}

beforeAll(() => {
	// jsdom has no scrollIntoView (the editor scrolls to its tabs on arrival).
	Element.prototype.scrollIntoView = vi.fn();
});

describe('EventEditor: Listings tab of a draft (#1416)', () => {
	it('shows Publish on the Listings tab when the event is a draft', () => {
		mount({ initialTab: 'listings', onPublish: vi.fn() });
		// One surface per viewport is in the DOM (the other is display:none in a browser);
		// jsdom has no CSS, so both are present.
		expect(screen.getAllByRole('button', { name: 'Publish event' }).length).toBeGreaterThan(0);
		expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
	});

	it('shows no Publish on the Listings tab when the event is not a draft', () => {
		mount({ initialTab: 'listings' });
		expect(screen.queryByRole('button', { name: 'Publish event' })).toBeNull();
	});
});
