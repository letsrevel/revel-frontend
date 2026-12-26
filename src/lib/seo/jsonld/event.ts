import type { EventDetailSchema } from '$lib/api/generated/types.gen';
import { getBackendUrl } from '$lib/config/api';
import { stripMarkup } from '../text';

interface PlaceLD {
	'@type': 'Place';
	name?: string;
	address?: {
		'@type': 'PostalAddress';
		streetAddress?: string;
		addressLocality?: string;
		addressCountry?: string;
	};
}

export interface EventJsonLd {
	'@context': 'https://schema.org';
	'@type': 'Event';
	name: string;
	description?: string;
	startDate: string;
	endDate?: string;
	eventStatus: string;
	eventAttendanceMode: string;
	location: PlaceLD;
	organizer: { '@type': 'Organization'; name: string };
	image?: string[];
	offers?: {
		'@type': 'Offer';
		url: string;
		price?: string;
		priceCurrency?: string;
		availability: string;
		validFrom?: string;
	};
}

function buildLocation(event: EventDetailSchema): PlaceLD {
	// Same sources as the event page: with a venue, its street and city win.
	const city = event.venue?.city ?? event.city;
	const street = event.venue ? event.venue.address : event.address;
	const place: PlaceLD = { '@type': 'Place', name: event.venue?.name || city?.name };
	if (street || city) {
		place.address = {
			'@type': 'PostalAddress',
			streetAddress: street || undefined,
			addressLocality: city?.name,
			addressCountry: city?.country
		};
	}
	return place;
}

export function generateEventJsonLd(event: EventDetailSchema, eventUrl: string): EventJsonLd {
	const startDate = event.start || new Date().toISOString();
	// An open-ended event has no real end (the API's internal end is start + 24 h).
	const endDate = event.is_open_ended ? undefined : event.end || startDate;

	const ld: EventJsonLd = {
		'@context': 'https://schema.org',
		'@type': 'Event',
		name: event.name,
		description: stripMarkup(event.description) || undefined,
		startDate,
		endDate,
		eventStatus: 'https://schema.org/EventScheduled',
		eventAttendanceMode: 'https://schema.org/OfflineEventAttendanceMode',
		location: buildLocation(event),
		organizer: { '@type': 'Organization', name: event.organization.name }
	};

	const images = [
		event.logo,
		event.cover_art,
		event.event_series?.logo,
		event.event_series?.cover_art,
		event.organization.logo,
		event.organization.cover_art
	]
		.filter((img): img is string => img != null)
		.map((img) => getBackendUrl(img));
	if (images.length > 0) ld.image = images;

	if (!event.requires_ticket) {
		// `is_full` (#825) is always public, unlike `max_attendees`/`attendee_count`
		// which the organizer may withhold. Deriving occupancy from those two would
		// publish "InStock" for a discreet event that is actually sold out.
		const isFull = event.is_full === true;
		ld.offers = {
			'@type': 'Offer',
			url: eventUrl,
			price: '0',
			priceCurrency: 'USD',
			availability: isFull ? 'https://schema.org/SoldOut' : 'https://schema.org/InStock',
			validFrom: event.rsvp_before || event.start || undefined
		};
	}

	return ld;
}
