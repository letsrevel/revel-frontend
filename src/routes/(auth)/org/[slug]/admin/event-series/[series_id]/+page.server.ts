import * as m from '$lib/paraglide/messages.js';
import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import {
	organizationadminrecurringeventsGetSeriesDetail,
	organizationadminrecurringeventsGetSeriesDrift,
	eventpublicdiscoveryListEvents,
	eventseriesGetEventSeries
} from '$lib/api';
import { readEtag } from '$lib/components/events/admin/editor/etag';
import { log } from '$lib/server/logger';
import type {
	EventSeriesRecurrenceDetailSchema,
	EventSeriesDriftSchema,
	EventInListSchema,
	FaqEntry
} from '$lib/api/generated/types.gen';

/**
 * Dashboard loader for a recurring series.
 *
 * Parallel-fetches admin detail, drift state, and upcoming occurrences. Drift and
 * upcoming are treated as advisory — a failure there logs and returns an empty
 * fallback instead of blocking the page render. The admin detail is load-bearing;
 * a 404/403 there becomes a SvelteKit error.
 *
 * Past occurrences are fetched lazily on tab click (see `+page.svelte`).
 */
export const load: PageServerLoad = async ({ parent, params, locals, fetch }) => {
	const { organization } = await parent();
	const user = locals.user;

	if (!user) {
		throw error(401, m['serverErrors.admin.loginRequiredViewSeries']());
	}

	const headers: HeadersInit = {
		Authorization: `Bearer ${user.accessToken}`
	};

	const [detailResult, driftResult, upcomingResult, faqResult] = await Promise.allSettled([
		organizationadminrecurringeventsGetSeriesDetail({
			fetch,
			path: { slug: organization.slug, series_id: params.series_id },
			headers
		}),
		organizationadminrecurringeventsGetSeriesDrift({
			fetch,
			path: { slug: organization.slug, series_id: params.series_id },
			headers
		}),
		eventpublicdiscoveryListEvents({
			fetch,
			headers,
			query: {
				event_series: params.series_id,
				include_past: false,
				order_by: 'start',
				page_size: 100
			}
		}),
		// The FAQ and its ETag come from the public series read (the admin detail has neither).
		eventseriesGetEventSeries({ fetch, path: { series_id: params.series_id }, headers })
	]);

	// Admin detail is required — surface 403/404 clearly.
	if (detailResult.status === 'rejected') {
		const err = detailResult.reason;
		if (typeof err === 'object' && err !== null && 'status' in err) {
			const status = (err as { status: number }).status;
			if (status === 404) throw error(404, m['serverErrors.common.seriesNotFound']());
			if (status === 403) throw error(403, m['serverErrors.common.permissionManageSeries']());
		}
		log.error('series_detail_load_failed', { error: err });
		throw error(500, m['serverErrors.common.loadSeriesFailed']());
	}

	const detailResponse = detailResult.value;
	if (detailResponse.error) {
		const status = (detailResponse as { response?: { status?: number } }).response?.status;
		if (status === 404) throw error(404, m['serverErrors.common.seriesNotFound']());
		if (status === 403) throw error(403, m['serverErrors.common.permissionManageSeries']());
		log.error('series_detail_response_error', { error: detailResponse.error });
		throw error(500, m['serverErrors.common.loadSeriesFailed']());
	}

	const series = detailResponse.data as EventSeriesRecurrenceDetailSchema;

	// Drift is advisory — never fatal. The FE should still render if the drift
	// endpoint blips; the banner simply won't appear this render.
	let drift: EventSeriesDriftSchema = { stale_occurrences: [] };
	if (driftResult.status === 'fulfilled' && !driftResult.value.error && driftResult.value.data) {
		drift = driftResult.value.data;
	} else if (driftResult.status === 'rejected') {
		log.warning('series_drift_fetch_failed');
	} else if (driftResult.status === 'fulfilled' && driftResult.value.error) {
		log.warning('series_drift_response_error');
	}

	// Upcoming occurrences likewise non-fatal — show the dashboard with an empty
	// list and let the user retry via the query refetch button.
	let upcoming: EventInListSchema[] = [];
	if (
		upcomingResult.status === 'fulfilled' &&
		!upcomingResult.value.error &&
		upcomingResult.value.data
	) {
		upcoming = upcomingResult.value.data.results || [];
	} else if (upcomingResult.status === 'rejected') {
		log.warning('series_upcoming_fetch_failed', { error: upcomingResult.reason });
	} else if (upcomingResult.status === 'fulfilled' && upcomingResult.value.error) {
		log.warning('series_upcoming_response_error');
	}

	// The FAQ is non-fatal too. On a failed read `faq` stays null: the editor then blocks
	// editing, so it cannot replace the stored FAQ without an ETag.
	let faq: FaqEntry[] | null = null;
	let faqEtag: string | null = null;
	if (faqResult.status === 'fulfilled' && !faqResult.value.error && faqResult.value.data) {
		faq = faqResult.value.data.faq ?? [];
		faqEtag = readEtag(faqResult.value);
	} else {
		log.warning('series_faq_fetch_failed');
	}

	return {
		seriesId: params.series_id,
		series,
		drift,
		upcoming,
		faq,
		faqEtag
	};
};
