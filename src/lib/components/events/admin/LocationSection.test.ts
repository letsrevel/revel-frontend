import { render, screen, fireEvent } from '@testing-library/svelte';
import { describe, it, expect, vi } from 'vitest';
import { QueryClient } from '@tanstack/svelte-query';
import QueryClientTestWrapper from '$lib/test-utils/QueryClientTestWrapper.svelte';
import LocationSection from './LocationSection.svelte';

const VALID = 'https://www.google.com/maps/embed?pb=abc';

function renderSection(onUpdate = vi.fn()) {
	const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
	render(QueryClientTestWrapper, {
		props: {
			client,
			component: LocationSection,
			componentProps: {
				formData: { address: '1 Main St', location_maps_embed: null },
				selectedCity: null,
				selectedVenue: null,
				organizationSlug: 'org',
				validationErrors: {},
				onUpdate,
				onCitySelect: vi.fn(),
				onVenueSelect: vi.fn()
			}
		}
	});
	return onUpdate;
}

async function openMaps(): Promise<HTMLTextAreaElement> {
	const toggle = screen
		.getAllByRole('button')
		.find((b) => b.getAttribute('aria-expanded') === 'false' && /map/i.test(b.textContent ?? ''));
	if (toggle) await fireEvent.click(toggle);
	return document.getElementById('location-maps-embed') as HTMLTextAreaElement;
}

describe('LocationSection map embed (#1367)', () => {
	it('keeps an invalid value as typed instead of dropping it', async () => {
		const onUpdate = renderSection();
		const field = await openMaps();
		await fireEvent.input(field, { target: { value: 'garbage' } });
		expect(onUpdate).toHaveBeenCalledWith({ location_maps_embed: 'garbage' });
	});

	it('stores the extracted URL for a valid value', async () => {
		const onUpdate = renderSection();
		const field = await openMaps();
		await fireEvent.input(field, { target: { value: VALID } });
		expect(onUpdate).toHaveBeenCalledWith({ location_maps_embed: VALID });
	});
});
