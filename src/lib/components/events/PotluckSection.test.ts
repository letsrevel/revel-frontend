/**
 * Edit and delete on other people's items follow `manage_potluck` (#1663), not the
 * `manage_event` right that drives the add button and the claim checkbox.
 */
import { render, screen } from '@testing-library/svelte';
import { QueryClient } from '@tanstack/svelte-query';
import { describe, it, expect } from 'vitest';
import QueryClientTestWrapper from '$lib/test-utils/QueryClientTestWrapper.svelte';
import PotluckSection from './PotluckSection.svelte';

const item = {
	id: 'item-1',
	name: 'Red Wine',
	item_type: 'alcohol',
	is_assigned: true,
	is_owned: false
};

function renderSection(hasManagePermission: boolean, canManageItems: boolean) {
	render(QueryClientTestWrapper, {
		props: {
			client: new QueryClient(),
			component: PotluckSection as never,
			componentProps: {
				event: { id: 'event-1', potluck_open: true },
				permissions: { canCreate: true, hasManagePermission, canManageItems },
				isAuthenticated: false,
				hasRSVPd: true,
				initialItems: [item]
			}
		}
	});
}

const edit = () => screen.queryByRole('button', { name: /edit red wine/i });
const remove = () => screen.queryByRole('button', { name: /delete red wine/i });

describe('PotluckSection item actions', () => {
	it('offers edit and delete with manage_potluck and without manage_event', () => {
		renderSection(false, true);
		expect(edit()).toBeInTheDocument();
		expect(remove()).toBeInTheDocument();
	});

	it('offers neither with manage_event and without manage_potluck', () => {
		renderSection(true, false);
		expect(screen.getByText('Red Wine')).toBeInTheDocument();
		expect(edit()).not.toBeInTheDocument();
		expect(remove()).not.toBeInTheDocument();
	});
});
