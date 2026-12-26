import { describe, it, expect } from 'vitest';
import { generateEventJsonLd } from '$lib/seo/jsonld/event';
import type { EventDetailSchema } from '$lib/api/generated/types.gen';

const baseEvent = {
	id: 'evt-1',
	name: 'Summer Festival',
	slug: 'summer-festival',
	description: 'A nice festival',
	start: '2026-07-01T18:00:00Z',
	end: '2026-07-01T23:00:00Z',
	status: 'scheduled',
	requires_ticket: false,
	max_attendees: 0,
	attendee_count: 10,
	rsvp_before: null,
	address: '10 Main St',
	city: { name: 'Berlin', country: 'DE' },
	logo: null,
	cover_art: null,
	event_series: null,
	organization: { id: 'org-1', name: 'Acme', slug: 'acme', logo: null, cover_art: null }
} as unknown as EventDetailSchema;

describe('generateEventJsonLd', () => {
	it('gives a plain-text description, like the organization and series builders (#1412)', () => {
		const ld = generateEventJsonLd(
			{
				...baseEvent,
				description: '# Party\n**Ages 3 < x**, entry > 10€ \\*\nBring <strong>x.</strong>y &amp; z'
			} as EventDetailSchema,
			'https://letsrevel.io/events/acme/summer-festival'
		);
		expect(ld.description).toBe('Party Ages 3 < x, entry > 10€ * Bring x.y & z');
	});

	it('omits endDate for an open-ended event', () => {
		const ld = generateEventJsonLd(
			{ ...baseEvent, is_open_ended: true } as EventDetailSchema,
			'https://letsrevel.io/events/acme/summer-festival'
		);
		expect('endDate' in JSON.parse(JSON.stringify(ld))).toBe(false);
	});

	it('keeps endDate for a regular event', () => {
		const ld = generateEventJsonLd(baseEvent, 'https://letsrevel.io/events/acme/summer-festival');
		expect(ld.endDate).toBe('2026-07-01T23:00:00Z');
	});

	it('returns a schema.org Event with required fields', () => {
		const ld = generateEventJsonLd(baseEvent, 'https://letsrevel.io/events/acme/summer-festival');
		expect(ld['@context']).toBe('https://schema.org');
		expect(ld['@type']).toBe('Event');
		expect(ld.name).toBe('Summer Festival');
		expect(ld.startDate).toBe('2026-07-01T18:00:00Z');
		expect(ld.eventStatus).toBe('https://schema.org/EventScheduled');
		expect(ld.eventAttendanceMode).toBe('https://schema.org/OfflineEventAttendanceMode');
	});

	it('falls back to current date when start is missing', () => {
		const e = { ...baseEvent, start: null } as unknown as EventDetailSchema;
		const ld = generateEventJsonLd(e, 'https://example.test/x');
		expect(ld.startDate).toMatch(/^\d{4}-\d{2}-\d{2}T/);
	});

	it('emits a free Offer when event does not require a ticket', () => {
		const ld = generateEventJsonLd(baseEvent, 'https://letsrevel.io/x');
		expect(ld.offers).toBeDefined();
		expect(ld.offers?.price).toBe('0');
		expect(ld.offers?.availability).toBe('https://schema.org/InStock');
	});

	// #690: availability comes from the always-public `is_full` (#825). Deriving
	// it from `max_attendees`/`attendee_count` published "InStock" for a discreet
	// event that was actually sold out.
	it('marks the Offer SoldOut when the backend flags the event as full', () => {
		const e = { ...baseEvent, is_full: true } as EventDetailSchema;
		const ld = generateEventJsonLd(e, 'https://letsrevel.io/x');
		expect(ld.offers?.availability).toBe('https://schema.org/SoldOut');
	});

	it('marks the Offer SoldOut even when capacity and count are withheld', () => {
		const e = {
			...baseEvent,
			is_full: true,
			max_attendees: null,
			attendee_count: null
		} as EventDetailSchema;
		const ld = generateEventJsonLd(e, 'https://letsrevel.io/x');
		expect(ld.offers?.availability).toBe('https://schema.org/SoldOut');
	});

	it('stays InStock when the flag is false, whatever the numbers say', () => {
		const e = {
			...baseEvent,
			is_full: false,
			max_attendees: 10,
			attendee_count: 10
		} as EventDetailSchema;
		const ld = generateEventJsonLd(e, 'https://letsrevel.io/x');
		expect(ld.offers?.availability).toBe('https://schema.org/InStock');
	});

	it('stays InStock when the flag is absent', () => {
		const e = { ...baseEvent, is_full: undefined } as EventDetailSchema;
		const ld = generateEventJsonLd(e, 'https://letsrevel.io/x');
		expect(ld.offers?.availability).toBe('https://schema.org/InStock');
	});
});

describe('generateEventJsonLd location (#1552)', () => {
	const url = 'https://letsrevel.io/x';
	const withVenue = (city: { name: string; country: string } | null): EventDetailSchema =>
		({
			...baseEvent,
			venue: { name: 'Hall', address: '1 Venue Rd', city }
		}) as unknown as EventDetailSchema;

	it("takes the city and country from the venue before the event's", () => {
		const ld = generateEventJsonLd(withVenue({ name: 'Zurich', country: 'CH' }), url);

		expect(ld.location.name).toBe('Hall');
		expect(ld.location.address?.streetAddress).toBe('1 Venue Rd');
		expect(ld.location.address?.addressLocality).toBe('Zurich');
		expect(ld.location.address?.addressCountry).toBe('CH');
	});

	it("falls back to the event's city when the venue has none", () => {
		const ld = generateEventJsonLd(withVenue(null), url);

		expect(ld.location.address?.addressLocality).toBe('Berlin');
		expect(ld.location.address?.addressCountry).toBe('DE');
	});

	it('gives an address for a venue city alone', () => {
		const e = {
			...withVenue({ name: 'Zurich', country: 'CH' }),
			address: null,
			city: null
		} as EventDetailSchema;

		expect(generateEventJsonLd(e, url).location.address?.addressLocality).toBe('Zurich');
	});

	it("does not mix the event's street into a venue without one", () => {
		const e = {
			...baseEvent,
			venue: { name: 'Hall', city: { name: 'Zurich', country: 'CH' } }
		} as unknown as EventDetailSchema;

		expect(generateEventJsonLd(e, url).location.address?.streetAddress).toBeUndefined();
	});
});
