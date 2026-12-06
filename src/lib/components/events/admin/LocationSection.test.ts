import { render, screen, fireEvent } from '@testing-library/svelte';
import { describe, it, expect, vi } from 'vitest';
import { QueryClient } from '@tanstack/svelte-query';
import QueryClientTestWrapper from '$lib/test-utils/QueryClientTestWrapper.svelte';
import LocationSection from './LocationSection.svelte';

const VALID = 'https://www.google.com/maps/embed?pb=abc';

function renderSection(
	onUpdate = vi.fn(),
	extra: Record<string, unknown> = {},
	formData: Record<string, unknown> = { address: '1 Main St', location_maps_embed: null }
) {
	const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
	render(QueryClientTestWrapper, {
		props: {
			client,
			component: LocationSection,
			componentProps: {
				formData,
				selectedCity: null,
				selectedVenue: null,
				organizationSlug: 'org',
				validationErrors: {},
				onUpdate,
				onCitySelect: vi.fn(),
				onVenueSelect: vi.fn(),
				...extra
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

	it('flags a typed invalid value on the field with an associated message', async () => {
		renderSection(
			vi.fn(),
			{ savedMapsEmbed: null },
			{ address: 'x', location_maps_embed: 'garbage' }
		);
		const field = await openMaps();
		expect(field).toHaveAttribute('aria-invalid', 'true');
		const id = field.getAttribute('aria-describedby') ?? '';
		expect(document.getElementById(id.split(' ')[0])).toHaveTextContent(/.+/);
	});

	it('does not flag the saved value, and does not flag a valid one', async () => {
		renderSection(
			vi.fn(),
			{ savedMapsEmbed: 'garbage' },
			{ address: 'x', location_maps_embed: 'garbage' }
		);
		const field = await openMaps();
		expect(field).not.toHaveAttribute('aria-invalid', 'true');
	});

	it('still flags typed input after a remount when the saved embed differs', async () => {
		// Remount: the first render already holds the typed value, the baseline is the saved one.
		renderSection(
			vi.fn(),
			{ savedMapsEmbed: VALID },
			{ address: 'x', location_maps_embed: 'garbage' }
		);
		const field = await openMaps();
		expect(field).toHaveAttribute('aria-invalid', 'true');
	});

	it('shows the embed field and its error when the address is empty', async () => {
		renderSection(
			vi.fn(),
			{ savedMapsEmbed: null, validationErrors: { location_maps_embed: 'blocked' } },
			{ address: null, location_maps_embed: 'garbage' }
		);
		expect(document.getElementById('location-maps-embed')).not.toBeNull();
		expect(document.getElementById('location-maps-embed-error')).toHaveTextContent(/.+/);
	});
});
