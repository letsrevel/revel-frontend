import { render, screen } from '@testing-library/svelte';
import { userEvent } from '@testing-library/user-event';
import { describe, it, expect, vi } from 'vitest';
import { QueryClient } from '@tanstack/svelte-query';
import LocationSection from './LocationSection.svelte';
import LocationSectionHarness from './LocationSectionHarness.test.svelte';
import QueryClientTestWrapper from '$lib/test-utils/QueryClientTestWrapper.svelte';
import * as m from '$lib/paraglide/messages.js';
import type { VenueDetailSchema } from '$lib/api/generated/types.gen';

vi.mock('$lib/api/generated/sdk.gen', () => ({
	organizationadminvenuesListVenues: vi.fn().mockResolvedValue({ data: { results: [] } })
}));

const venue = {
	id: 'venue_1',
	name: 'The Hall',
	address: '1 Public St',
	city: { id: 1, name: 'Rome', country: 'Italy' }
} as unknown as VenueDetailSchema;

function setup(
	formData: Record<string, unknown>,
	selectedVenue: VenueDetailSchema | null = null,
	selectedCity: unknown = null
) {
	const onUpdate = vi.fn();
	const onVenueSelect = vi.fn();
	const onCitySelect = vi.fn();
	const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
	render(QueryClientTestWrapper, {
		props: {
			client,
			component: LocationSection,
			componentProps: {
				formData,
				selectedCity,
				selectedVenue,
				organizationSlug: 'acme',
				validationErrors: {},
				onUpdate,
				onCitySelect,
				onVenueSelect
			}
		}
	});
	return { onUpdate, onVenueSelect, onCitySelect };
}

describe('LocationSection venue visibility copy (#1254)', () => {
	it('says venue addresses are public and offers a custom address when a venue is selected', () => {
		setup({ venue_id: 'venue_1', address: venue.address }, venue);

		expect(screen.getByText(m['locationSection.venuePublicNote']())).toBeInTheDocument();
		expect(
			screen.getByRole('button', { name: m['locationSection.useCustomAddressInstead']() })
		).toBeInTheDocument();
		// The event address visibility select is not offered in venue mode
		expect(screen.queryByLabelText(m['locationSection.addressVisibility']())).toBeNull();
	});

	it('switches to custom-address mode from the note', async () => {
		const user = userEvent.setup();
		// A harness that applies the callbacks, so the rendered fields show the real result.
		const onUpdate = vi.fn();
		const onVenueSelect = vi.fn();
		const onCitySelect = vi.fn();
		render(LocationSectionHarness, {
			props: {
				client: new QueryClient({ defaultOptions: { queries: { retry: false } } }),
				initialFormData: { venue_id: 'venue_1', address: venue.address, city_id: 1 },
				initialCity: venue.city,
				initialVenue: venue,
				onUpdate,
				onCitySelect,
				onVenueSelect
			}
		});

		await user.click(
			screen.getByRole('button', { name: m['locationSection.useCustomAddressInstead']() })
		);

		expect(onVenueSelect).toHaveBeenCalledWith(null);
		// The location must stay private: the venue's public address and city do not carry over.
		expect(onUpdate).toHaveBeenCalledWith({
			address: null,
			city_id: null,
			location_maps_url: null,
			location_maps_embed: null
		});
		expect(onCitySelect).toHaveBeenCalledWith(null);
		expect(screen.queryByText(m['locationSection.venuePublicNote']())).toBeNull();
		expect(screen.getByLabelText(m['locationSection.addressVisibility']())).toBeInTheDocument();
		// The rendered fields are empty: the venue's address and city did not carry over.
		const addressInput = document.getElementById('location-address') as HTMLInputElement;
		expect(addressInput.value).toBe('');
		expect(
			screen.queryByRole('button', { name: m['cityAutocomplete.clearSelection']() })
		).toBeNull();
		expect((document.getElementById('city-search') as HTMLInputElement).value).toBe('');
		// The button unmounted: focus moves to the address field, not <body> (WCAG 2.4.3).
		expect(document.activeElement).toBe(addressInput);
	});

	it('does not carry the previous map links into the custom address', async () => {
		const user = userEvent.setup();
		const onUpdate = vi.fn();
		render(LocationSectionHarness, {
			props: {
				client: new QueryClient({ defaultOptions: { queries: { retry: false } } }),
				initialFormData: {
					venue_id: 'venue_1',
					address: venue.address,
					city_id: 1,
					location_maps_url: 'https://maps.app.goo.gl/hall',
					location_maps_embed: 'https://www.google.com/maps/embed?pb=hall'
				},
				initialCity: venue.city,
				initialVenue: venue,
				onUpdate,
				onCitySelect: vi.fn(),
				onVenueSelect: vi.fn()
			}
		});

		await user.click(
			screen.getByRole('button', { name: m['locationSection.useCustomAddressInstead']() })
		);

		expect(onUpdate).toHaveBeenCalledWith(
			expect.objectContaining({ location_maps_url: null, location_maps_embed: null })
		);
		// The fresh address form starts with the maps section closed, as for a new address.
		expect(
			screen.getByRole('button', { name: m['locationSection.mapsSection']() })
		).toHaveAttribute('aria-expanded', 'false');
		expect(document.getElementById('location-maps-url')).toBeNull();
		expect(document.getElementById('location-maps-embed')).toBeNull();
		expect(screen.queryByText(m['detailsStep.mapsPreview']())).toBeNull();
		expect(document.querySelector('iframe')).toBeNull();
	});

	it('starts a new address with the maps section closed after "Change location type"', async () => {
		const user = userEvent.setup();
		render(LocationSectionHarness, {
			props: {
				client: new QueryClient({ defaultOptions: { queries: { retry: false } } }),
				initialFormData: {
					address: '5 Old Rd',
					location_maps_url: 'https://maps.app.goo.gl/old',
					location_maps_embed: 'https://www.google.com/maps/embed?pb=old'
				},
				initialCity: null,
				initialVenue: null,
				onUpdate: vi.fn(),
				onCitySelect: vi.fn(),
				onVenueSelect: vi.fn()
			}
		});
		const mapsToggle = () =>
			screen.getByRole('button', { name: m['locationSection.mapsSection']() });
		expect(mapsToggle()).toHaveAttribute('aria-expanded', 'true');

		await user.click(
			screen.getByRole('button', { name: m['locationSection.changeLocationType']() })
		);
		await user.click(
			screen.getByRole('button', { name: new RegExp(m['locationSection.addAddress']()) })
		);

		expect(mapsToggle()).toHaveAttribute('aria-expanded', 'false');
		expect(document.getElementById('location-maps-url')).toBeNull();
	});

	it('shows the reworded hint, without "private venues", in address mode', () => {
		setup({ address: '5 Secret Rd' });

		const hint = m['detailsStep.addressVisibilityHint']();
		expect(screen.getByText(hint)).toBeInTheDocument();
		expect(hint).not.toMatch(/private venues/i);
		expect(screen.queryByText(m['locationSection.venuePublicNote']())).toBeNull();
	});
});

describe('LocationSection venue clearing and maps toggle (#1269, #1270)', () => {
	it('clears the venue address and city when the selection is cleared', async () => {
		const user = userEvent.setup();
		const { onUpdate, onCitySelect } = setup(
			{ venue_id: 'venue_1', address: venue.address, city_id: 1 },
			venue,
			venue.city
		);
		await user.click(screen.getByRole('button', { name: m['venueSelector.clear']() }));
		expect(onUpdate).toHaveBeenCalledWith({ venue_id: null, city_id: null, address: null });
		expect(onCitySelect).toHaveBeenCalledWith(null);
	});

	it('clears venue, city and address when switching from a venue to a custom address', async () => {
		const user = userEvent.setup();
		const { onUpdate, onCitySelect } = setup(
			{ venue_id: 'venue_1', address: venue.address, city_id: 1 },
			venue,
			venue.city
		);
		await user.click(
			screen.getByRole('button', { name: m['locationSection.useCustomAddressInstead']() })
		);
		expect(onUpdate).toHaveBeenCalledWith({ venue_id: null, city_id: null, address: null });
		expect(onCitySelect).toHaveBeenCalledWith(null);
	});

	it('keeps the venue picker open after clearing the venue of a loaded event', async () => {
		const user = userEvent.setup();
		render(LocationSectionHarness, {
			props: {
				client: new QueryClient({ defaultOptions: { queries: { retry: false } } }),
				initialFormData: { venue_id: 'venue_1', address: venue.address, city_id: 1 },
				initialCity: venue.city,
				initialVenue: venue,
				onUpdate: vi.fn(),
				onCitySelect: vi.fn(),
				onVenueSelect: vi.fn()
			}
		});
		await user.click(screen.getByRole('button', { name: m['venueSelector.clear']() }));
		expect(screen.getByText(m['venueSelector.placeholder']())).toBeVisible();
	});

	it('keeps a city that did not come from the venue when the venue is cleared', async () => {
		const user = userEvent.setup();
		const { onUpdate, onCitySelect } = setup(
			{ venue_id: 'venue_1', address: venue.address, city_id: 99 },
			venue,
			{ id: 99, name: 'Default City' }
		);
		await user.click(screen.getByRole('button', { name: m['venueSelector.clear']() }));
		expect(onUpdate).toHaveBeenCalledWith({ venue_id: null, address: null });
		expect(onCitySelect).not.toHaveBeenCalled();
	});

	it('lets the organizer close the maps section while map data exists', async () => {
		const user = userEvent.setup();
		render(LocationSectionHarness, {
			props: {
				client: new QueryClient({ defaultOptions: { queries: { retry: false } } }),
				initialFormData: { address: '5 Own St', location_maps_url: 'https://maps.app.goo.gl/x' },
				initialCity: null,
				initialVenue: null,
				onUpdate: vi.fn(),
				onCitySelect: vi.fn(),
				onVenueSelect: vi.fn()
			}
		});
		const toggle = screen.getByRole('button', { name: m['locationSection.mapsSection']() });
		expect(toggle).toHaveAttribute('aria-expanded', 'true');
		await user.click(toggle);
		expect(toggle).toHaveAttribute('aria-expanded', 'false');
		await user.click(screen.getByLabelText(m['locationSection.addressVisibility']()));
		expect(toggle).toHaveAttribute('aria-expanded', 'false');
	});
});
