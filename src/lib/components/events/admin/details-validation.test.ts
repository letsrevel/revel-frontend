import { describe, it, expect } from 'vitest';
import { validateDetailsFields, validateMapsEmbedField } from './details-validation';

describe('validateDetailsFields', () => {
	it('passes with a city and no embed', () => {
		expect(validateDetailsFields({ city_id: 'c1', location_maps_embed: null })).toEqual({});
	});

	it('requires a city', () => {
		expect(validateDetailsFields({ city_id: null })).toHaveProperty('city_id');
	});

	it('refuses a malformed map embed', () => {
		const errors = validateDetailsFields({ city_id: 'c1', location_maps_embed: 'garbage' });
		expect(errors).toHaveProperty('location_maps_embed');
	});

	it('accepts a valid map embed', () => {
		expect(
			validateDetailsFields({
				city_id: 'c1',
				location_maps_embed: 'https://www.google.com/maps/embed?pb=abc'
			})
		).toEqual({});
	});

	it('validateMapsEmbedField ignores an untouched stored value and checks a changed one', () => {
		expect(validateMapsEmbedField({ location_maps_embed: 'legacy' }, 'legacy')).toBe('');
		expect(validateMapsEmbedField({ location_maps_embed: 'garbage' }, null)).not.toBe('');
		expect(validateMapsEmbedField({ venue_id: 'v', location_maps_embed: 'garbage' }, null)).toBe(
			''
		);
	});
});
