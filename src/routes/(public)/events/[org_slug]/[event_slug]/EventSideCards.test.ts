import { render, screen } from '@testing-library/svelte';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { QueryClient } from '@tanstack/svelte-query';
import EventSideCards from './EventSideCards.svelte';
import QueryClientTestWrapper from '$lib/test-utils/QueryClientTestWrapper.svelte';
import { resetDismissedForTests } from '$lib/utils/admin-warnings/dismissed.svelte';

vi.mock('$lib/api', () => ({
	eventpublicdetailsGetEventAttendees: vi.fn(async () => ({
		data: { results: [{ display_name: 'Ada', role: 'owner' }], next: null }
	})),
	eventpublicdetailsGetPronounDistribution: vi.fn()
}));

function renderCards(viewer: {
	isOwner: boolean;
	isStaff?: boolean;
	rsvp: 'yes' | 'no';
	listHidden?: boolean;
}) {
	const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
	return render(QueryClientTestWrapper, {
		props: {
			client,
			component: EventSideCards,
			componentProps: {
				data: {
					isAuthenticated: true,
					isMember: false,
					isOwner: viewer.isOwner,
					isStaff: viewer.isStaff ?? false,
					userVisibility: 'never'
				},
				event: {
					id: 'e1',
					attendee_count: 1,
					organization: { id: 'o1', slug: 'org', name: 'Org' },
					visibility_settings: { show_attendee_list: !viewer.listHidden }
				},
				userStatus: { tickets: [], rsvp: { status: viewer.rsvp } },
				viewerVisibility: { show_attendee_list: true, show_pronoun_distribution: false },
				variant: 'desktop'
			}
		}
	});
}

describe('EventSideCards — hint for hosts whom guests do not see', () => {
	beforeEach(() => {
		window.localStorage.clear();
		resetDismissedForTests();
	});

	it('shows it to an attending owner with "never"', async () => {
		renderCards({ isOwner: true, rsvp: 'yes' });
		expect(await screen.findByTestId('hidden-from-guests-hint')).toBeInTheDocument();
	});

	it('shows it to an attending staff member with "never"', async () => {
		renderCards({ isOwner: false, isStaff: true, rsvp: 'yes' });
		expect(await screen.findByTestId('hidden-from-guests-hint')).toBeInTheDocument();
	});

	it.each([
		{ isOwner: false, rsvp: 'yes' as const },
		{ isOwner: true, rsvp: 'no' as const },
		// The owner still sees the list, but guests do not.
		{ isOwner: true, rsvp: 'yes' as const, listHidden: true }
	])('does not show it for %j', async (viewer) => {
		renderCards(viewer);
		await screen.findByText('Ada');
		expect(screen.queryByTestId('hidden-from-guests-hint')).not.toBeInTheDocument();
	});
});
