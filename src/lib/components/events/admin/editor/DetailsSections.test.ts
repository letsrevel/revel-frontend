import { render } from '@testing-library/svelte';
import { describe, it, expect, vi } from 'vitest';
import { QueryClient } from '@tanstack/svelte-query';
import QueryClientTestWrapper from '$lib/test-utils/QueryClientTestWrapper.svelte';
import DetailsSections from './DetailsSections.svelte';
import type { OrganizationRetrieveSchema } from '$lib/api/generated/types.gen';

function renderSections(acceptRequests: boolean): void {
	render(QueryClientTestWrapper, {
		props: {
			client: new QueryClient({ defaultOptions: { queries: { retry: false } } }),
			component: DetailsSections,
			componentProps: {
				formData: {
					name: 'Members night',
					visibility: 'public',
					event_type: 'members-only',
					start: '2099-01-01T10:00:00Z'
				},
				validationErrors: {},
				mode: 'edit',
				isEditMode: true,
				ticketingLocked: true,
				onUpdate: vi.fn(),
				onUpdateImages: vi.fn(),
				eventId: 'evt-1',
				organization: {
					id: 'org-1',
					slug: 'acme',
					accept_membership_requests: acceptRequests
				} as unknown as OrganizationRetrieveSchema,
				eventSeries: [],
				questionnaires: [],
				selectedCity: null,
				selectedVenue: null,
				onCitySelect: vi.fn(),
				onVenueSelect: vi.fn(),
				selectedResourceIds: [],
				onResourcesChange: vi.fn(),
				scheduleRows: [],
				disabled: false
			}
		}
	});
}

describe('DetailsSections organization threading (#1314 B3)', () => {
	const b3 = () => document.querySelector('[data-warning-id="B3"]');

	it('shows B3 with the organization settings link when requests are off', () => {
		renderSections(false);
		expect(b3()).toHaveTextContent('Nobody can become a member');
		const link = b3()?.querySelector('a');
		expect(link).toHaveAttribute('href', '/org/acme/admin/settings#accept_membership_requests');
	});

	it('shows no B3 when the organization accepts requests', () => {
		renderSections(true);
		expect(b3()).toBeNull();
	});
});
