/**
 * HTTP calls of the public day member pass page (BE #2072, API shape section 5).
 *
 * The token, name, email and code never go into a log line. A thrown error is
 * logged by its class name only, because its message can carry the request URL.
 * No Authorization header: the person has no login.
 */
import { daymemberpassDeleteData, daymemberpassGetPass } from '$lib/api/generated/sdk.gen';
import type { DayMemberPassSchema } from '$lib/api/generated/types.gen';
import { log } from '$lib/server/logger';

interface EventSummary {
	eventName: string;
	eventStart: string;
	eventTimezone: string;
	organizationName: string;
	organizationSlug: string;
}

export interface WaitingPass extends EventSummary {
	state: 'waiting';
	eventLocation: string | null;
	/** Only an http(s) URL; anything else is `null`. */
	eventLocationUrl: string | null;
	tierName: string;
	fullName: string;
	email: string;
	code: string;
	texts: string[];
	deleteAfter: string;
	/** Markdown, the "Your data" part of the email. Untrusted. */
	dataNotice: string | null;
	/** The organizer's verified contact, else the support address. */
	contactEmail: string | null;
}

/** The end states carry no personal data, whatever the backend sends. */
export type EndedPass = EventSummary & { state: 'confirmed' | 'deleted' | 'cancelled' };

export type DayMemberPass =
	WaitingPass | EndedPass | { state: 'not_found' | 'throttled' | 'error' };

export type DeleteOutcome = 'deleted' | 'confirmed' | 'not_found' | 'throttled' | 'error';

function webUrl(value: string | null | undefined): string | null {
	if (!value) return null;
	try {
		const { protocol } = new URL(value);
		return protocol === 'http:' || protocol === 'https:' ? value : null;
	} catch {
		return null;
	}
}

function toView(body: DayMemberPassSchema): DayMemberPass {
	const summary: EventSummary = {
		eventName: body.event_name,
		eventStart: body.event_start,
		eventTimezone: body.event_timezone,
		organizationName: body.organization_name,
		organizationSlug: body.organization_slug
	};
	switch (body.state) {
		case 'confirmed':
		case 'deleted':
		case 'cancelled':
			return { state: body.state, ...summary };
		case 'waiting':
			if (!body.full_name || !body.email || !body.code || !body.delete_after) break;
			return {
				state: 'waiting',
				...summary,
				eventLocation: body.event_location ?? null,
				eventLocationUrl: webUrl(body.event_location_url),
				tierName: body.tier_name,
				fullName: body.full_name,
				email: body.email,
				code: body.code,
				texts: body.texts ?? [],
				deleteAfter: body.delete_after,
				dataNotice: body.data_notice || null,
				contactEmail: body.organization_contact_email || null
			};
	}
	log.warning('day_member_pass_unreadable');
	return { state: 'error' };
}

function errorName(error: unknown): string {
	return error instanceof Error ? error.name : typeof error;
}

export async function getDayMemberPass(
	fetch: typeof globalThis.fetch,
	token: string
): Promise<DayMemberPass> {
	try {
		const res = await daymemberpassGetPass({ query: { token }, fetch });
		const status = res.response?.status;
		if (status === 200 && res.data) return toView(res.data);
		if (status === 404) return { state: 'not_found' };
		if (status === 429) return { state: 'throttled' };
		log.warning('day_member_pass_load_unexpected', { status });
	} catch (err) {
		log.warning('day_member_pass_load_failed', { error_name: errorName(err) });
	}
	return { state: 'error' };
}

export async function deleteDayMemberPass(
	fetch: typeof globalThis.fetch,
	token: string
): Promise<DeleteOutcome> {
	try {
		const res = await daymemberpassDeleteData({ query: { token }, fetch });
		const status = res.response?.status;
		if (status === 204) return 'deleted';
		const code = (res.error as { code?: unknown } | undefined)?.code;
		if (status === 409 && code === 'day_member_confirmed') return 'confirmed';
		if (status === 404) return 'not_found';
		if (status === 429) return 'throttled';
		log.warning('day_member_pass_delete_unexpected', { status });
	} catch (err) {
		log.warning('day_member_pass_delete_failed', { error_name: errorName(err) });
	}
	return 'error';
}
