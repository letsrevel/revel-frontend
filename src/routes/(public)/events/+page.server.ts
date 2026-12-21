import * as m from '$lib/paraglide/messages.js';
import type { PageServerLoad } from './$types';
import { eventpublicdiscoveryListEvents } from '$lib/api';
import type { EventType, Visibility } from '$lib/api/generated/types.gen';
import { error as svelteKitError } from '@sveltejs/kit';
import { buildSeo } from '$lib/seo';
import { resolveLang } from '$lib/seo/server';
import { log } from '$lib/server/logger';
import { parseTagsParam } from '$lib/utils/tags';
import { getPersonaFilter } from '$lib/server/persona';
import { allowsPersonaDefault } from '$lib/utils/demo-persona';

const EVENT_TYPES: readonly EventType[] = ['public', 'private', 'members-only'];
const VISIBILITIES: readonly Visibility[] = [
	'public',
	'unlisted',
	'private',
	'members-only',
	'staff-only'
];
const ORDER_BY_VALUES = ['start', '-start', 'distance'] as const;

/** Narrow a raw query-param string to one of the allowed literal values. */
function pickAllowed<T extends string>(value: string | null, allowed: readonly T[]): T | undefined {
	return allowed.find((candidate) => candidate === value);
}

export const load: PageServerLoad = async ({ request, url, fetch, locals, cookies }) => {
	const lang = resolveLang(request);
	const seo = buildSeo({ kind: 'events-listing', url, lang });
	// Parse query parameters
	const search = url.searchParams.get('search') || undefined;
	const page = parseInt(url.searchParams.get('page') || '1');
	const pageSize = 20;

	// Parse filter parameters
	const cityId = url.searchParams.get('city_id');
	// On a tenant host this list IS the tenant's events (#1056): the organization
	// filter is forced to the tenant, overriding any `organization` /
	// `organization_slug` in the query (the loader never reads the slug param).
	const organization = locals.tenant?.id ?? (url.searchParams.get('organization') || undefined);
	const eventType = pickAllowed(url.searchParams.get('event_type'), EVENT_TYPES);
	const visibility = pickAllowed(url.searchParams.get('visibility'), VISIBILITIES);
	// Demo personas: a default tag filter, where the URL allows one. Never on a tenant
	// host: that list is one organization's, and the default could hide its events.
	const personaTag = locals.tenant ? null : await getPersonaFilter(cookies, fetch);
	const tags =
		personaTag && allowsPersonaDefault(url)
			? [personaTag]
			: parseTagsParam(url.searchParams.get('tags'));
	const includePast = url.searchParams.get('include_past') === 'true';
	const ticketType = url.searchParams.get('ticket_type') || undefined;
	const requiresTicket =
		ticketType === 'ticketed' ? true : ticketType === 'free' ? false : undefined;
	const orderBy = pickAllowed(url.searchParams.get('order_by'), ORDER_BY_VALUES) ?? 'distance';

	try {
		// Prepare query parameters
		const queryParams = {
			search,
			city_id: cityId ? parseInt(cityId) : undefined,
			organization,
			event_type: eventType,
			visibility: visibility,
			tags,
			page,
			page_size: pageSize,
			include_past: includePast,
			requires_ticket: requiresTicket,
			order_by: orderBy
		};

		// Prepare headers with authentication if user is logged in
		const headers: HeadersInit = {};
		if (locals.user?.accessToken) {
			headers['Authorization'] = `Bearer ${locals.user.accessToken}`;
		}

		// Call the API with SSR-compatible fetch and auth headers
		const response = await eventpublicdiscoveryListEvents({
			fetch,
			query: queryParams,
			headers
		});

		// Handle API errors
		if (response.error) {
			log.error('events_load_failed', { error: response.error });
			throw svelteKitError(500, m['serverErrors.public.loadEventsRetryLater']());
		}

		// Type guard: ensure response.data exists
		if (!response.data) {
			log.error('events_load_invalid_response');
			throw svelteKitError(500, m['serverErrors.public.invalidApiResponse']());
		}

		// Return paginated data
		return {
			seo,
			personaTag,
			events: response.data.results,
			totalCount: response.data.count,
			page,
			pageSize,
			nextUrl: response.data.next,
			previousUrl: response.data.previous,
			filters: {
				search,
				cityId: cityId ? parseInt(cityId) : undefined,
				organization,
				eventType,
				visibility,
				tags,
				includePast,
				orderBy
			}
		};
	} catch (err) {
		log.error('events_load_error', { error: err });

		// Return empty state rather than throwing to allow graceful degradation
		return {
			seo,
			personaTag,
			events: [],
			totalCount: 0,
			page: 1,
			pageSize: 20,
			nextUrl: null,
			previousUrl: null,
			filters: {},
			error: m['serverErrors.public.loadEventsRetryLater']()
		};
	}
};
