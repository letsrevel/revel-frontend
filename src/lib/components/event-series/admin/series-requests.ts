import {
	organizationadminrecurringeventsCreateRecurringEvent,
	organizationadminrecurringeventsGenerateEvents,
	organizationadminrecurringeventsUpdateTemplate
} from '$lib/api/generated/sdk.gen';
import type {
	GenerateSeriesEventsSchema,
	PropagateScope,
	RecurringEventCreateSchema,
	TemplateEditSchema
} from '$lib/api/generated/types.gen';
import * as m from '$lib/paraglide/messages.js';
import {
	throwIfOrgVisibilityRequired,
	withOrgVisibility,
	type OrgVisibilityPrompt
} from '$lib/components/organization/org-visibility-prompt.svelte';
import { orgVisibilityBody } from '$lib/utils/org-visibility-error';

/**
 * Series requests that can make an event live (#1470). Each one wraps the call in
 * `withOrgVisibility`: on `org_visibility_too_low` the organizer picks a
 * visibility and the same request is sent again with `org_visibility`.
 * `OrgVisibilityCancelled` means the organizer dismissed the prompt; callers stay silent.
 */
type Prompt = Pick<OrgVisibilityPrompt, 'ask' | 'inform'>;

/** First readable message of an error body: `detail`, else the first field error, else `fallback`. */
export function seriesErrorMessage(payload: unknown, fallback: string): string {
	if (!payload || typeof payload !== 'object') return fallback;
	const body = Object.fromEntries(Object.entries(payload));
	if (typeof body.detail === 'string') return body.detail;
	const errors = body.errors;
	if (errors && typeof errors === 'object' && !Array.isArray(errors)) {
		const first: unknown = Object.values(errors)[0];
		if (typeof first === 'string') return first;
		if (Array.isArray(first) && typeof first[0] === 'string') return first[0];
	}
	return fallback;
}

function bearer(accessToken: string | null): { Authorization: string } {
	if (!accessToken) throw new Error(m['eventEditPage.error_notAuthenticated']());
	return { Authorization: `Bearer ${accessToken}` };
}

export async function generateSeriesEvents(args: {
	slug: string;
	seriesId: string;
	/** ISO date-time, or empty for the series' default window. */
	until: string;
	accessToken: string | null;
	prompt: Prompt;
}) {
	const headers = bearer(args.accessToken);
	const fallback = m['recurringEvents.generateNow.errorToast']();
	return withOrgVisibility(async (orgVisibility) => {
		const fields = {
			...(args.until.trim() ? { until: args.until } : {}),
			...orgVisibilityBody(orgVisibility)
		};
		// TODO(#1470 regen): `org_visibility` is not in GenerateSeriesEventsSchema yet (all-optional
		// type rejects the extra key); set the typed field and drop the cast after regen.
		const response = await organizationadminrecurringeventsGenerateEvents({
			path: { slug: args.slug, series_id: args.seriesId },
			body: Object.keys(fields).length > 0 ? (fields as GenerateSeriesEventsSchema) : null,
			headers
		});
		if (response.error) {
			throwIfOrgVisibilityRequired(response.error);
			throw new Error(seriesErrorMessage(response.error, fallback));
		}
		return response.data ?? [];
	}, args.prompt);
}

export async function updateSeriesTemplate(args: {
	slug: string;
	seriesId: string;
	propagate: PropagateScope;
	diff: TemplateEditSchema;
	accessToken: string | null;
	prompt: Prompt;
}) {
	const headers = bearer(args.accessToken);
	const fallback = m['recurringEvents.templateDialog.errorToast']();
	return withOrgVisibility(async (orgVisibility) => {
		const response = await organizationadminrecurringeventsUpdateTemplate({
			path: { slug: args.slug, series_id: args.seriesId },
			query: { propagate: args.propagate },
			body: { ...args.diff, ...orgVisibilityBody(orgVisibility) },
			headers
		});
		if (response.error) {
			throwIfOrgVisibilityRequired(response.error);
			throw new Error(seriesErrorMessage(response.error, fallback));
		}
		return response.data;
	}, args.prompt);
}

/**
 * The retry field is nested: `event.org_visibility` (generate and template take it top-level).
 * `toError` turns a failed response body into the Error the caller wants to throw
 * (the wizard attaches per-field messages to it).
 */
export async function createRecurringSeries(args: {
	slug: string;
	body: RecurringEventCreateSchema;
	prompt: Prompt;
	toError: (payload: unknown) => Error;
}) {
	return withOrgVisibility(async (orgVisibility) => {
		const response = await organizationadminrecurringeventsCreateRecurringEvent({
			path: { slug: args.slug },
			body: { ...args.body, event: { ...args.body.event, ...orgVisibilityBody(orgVisibility) } }
		});
		if (response.error) {
			throwIfOrgVisibilityRequired(response.error);
			throw args.toError(response.error);
		}
		if (!response.data) throw new Error(m['recurringEvents.error.422Generic']());
		return response.data;
	}, args.prompt);
}
