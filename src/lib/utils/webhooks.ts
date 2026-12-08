import type {
	DestinationCreateSchema,
	DestinationSchema,
	DestinationUpdateSchema,
	DiscordCredentialsPatch,
	PushoverCredentialsPatch,
	SlackCredentialsPatch,
	SummaryCadence,
	TestSendResultSchema
} from '$lib/api/generated/types.gen';
import { isImpersonatedSessionError } from '$lib/utils/impersonation';

/** Providers the UI offers. `generic` exists in the backend but is never rendered. */
export const PROVIDERS = ['discord', 'slack', 'pushover'] as const;
export type WebhookProvider = (typeof PROVIDERS)[number];

export function isSupportedProvider(value: unknown): value is WebhookProvider {
	return (PROVIDERS as readonly unknown[]).includes(value);
}

/**
 * Hard cap per organization. Mirrors the backend setting
 * WEBHOOKS_MAX_DESTINATIONS_PER_ORG (default 10); a deployment that raises it only
 * greys out "Add" early here. The backend still enforces it (destination_limit_reached).
 */
export const MAX_DESTINATIONS = 10;

/**
 * `disabled_reason` strings the backend writes. They are matched literally, so
 * keep them in step with revel-backend `src/webhooks/service/destinations.py`.
 */
export const DISABLED_BY_ORG_REASON = 'disabled by the organization';
export const DISABLED_BY_ADMIN_REASON = 'disabled by an admin';

/** Pushover priorities the API accepts. */
export const PUSHOVER_PRIORITIES = [-2, -1, 0, 1] as const;

export type DestinationFormValues = {
	name: string;
	provider: WebhookProvider;
	discordUrl: string;
	discordThreadId: string;
	slackUrl: string;
	pushoverAppToken: string;
	pushoverUserKey: string;
	/** `null` = keep the stored value (edit mode). Create mode starts at 0. */
	pushoverPriority: number | null;
	eventTypes: string[];
	summaryCadence: SummaryCadence;
	summaryHour: number;
	/** `null` = organization default. */
	timezone: string | null;
	sendEmptySummary: boolean;
	includeAttendeeNames: boolean;
	/** The terms version the user ticked; `null` when not accepted. */
	acceptTermsVersion: string | null;
};

export function emptyFormValues(provider: WebhookProvider = 'discord'): DestinationFormValues {
	return {
		name: '',
		provider,
		discordUrl: '',
		discordThreadId: '',
		slackUrl: '',
		pushoverAppToken: '',
		pushoverUserKey: '',
		pushoverPriority: 0,
		eventTypes: [],
		summaryCadence: 'off',
		summaryHour: 8,
		timezone: null,
		sendEmptySummary: false,
		includeAttendeeNames: false,
		acceptTermsVersion: null
	};
}

/** Edit-mode starting values. Credential inputs start empty (write-only). */
export function formValuesFromDestination(d: DestinationSchema): DestinationFormValues {
	const provider = isSupportedProvider(d.provider) ? d.provider : 'discord';
	return {
		...emptyFormValues(provider),
		name: d.name,
		pushoverPriority: null,
		eventTypes: (d.event_types ?? []).filter((t): t is string => typeof t === 'string'),
		summaryCadence: (d.summary_cadence as SummaryCadence | undefined) ?? 'off',
		summaryHour: d.summary_hour ?? 8,
		timezone: d.timezone ?? null,
		sendEmptySummary: d.send_empty_summary ?? false,
		includeAttendeeNames: d.include_attendee_names
	};
}

const trimmed = (s: string): string => s.trim();

export function buildCreatePayload(values: DestinationFormValues): DestinationCreateSchema {
	let credentials: DestinationCreateSchema['credentials'];
	if (values.provider === 'discord') {
		const thread = trimmed(values.discordThreadId);
		credentials = {
			provider: 'discord',
			url: trimmed(values.discordUrl),
			...(thread ? { thread_id: thread } : {})
		};
	} else if (values.provider === 'slack') {
		credentials = { provider: 'slack', url: trimmed(values.slackUrl) };
	} else {
		credentials = {
			provider: 'pushover',
			app_token: trimmed(values.pushoverAppToken),
			user_key: trimmed(values.pushoverUserKey),
			priority: values.pushoverPriority ?? 0
		};
	}
	const payload: DestinationCreateSchema = {
		name: trimmed(values.name),
		event_types: values.eventTypes,
		credentials,
		summary_cadence: values.summaryCadence,
		summary_hour: values.summaryHour,
		send_empty_summary: values.sendEmptySummary,
		include_attendee_names: values.includeAttendeeNames
	};
	if (values.timezone) payload.timezone = values.timezone;
	if (values.includeAttendeeNames && values.acceptTermsVersion) {
		payload.accept_attendee_names_terms_version = values.acceptTermsVersion;
	}
	return payload;
}

function buildCredentialsPatch(
	values: DestinationFormValues
): DestinationUpdateSchema['credentials'] | undefined {
	if (values.provider === 'discord') {
		const patch: DiscordCredentialsPatch = { provider: 'discord' };
		const url = trimmed(values.discordUrl);
		const thread = trimmed(values.discordThreadId);
		if (url) patch.url = url;
		if (thread) patch.thread_id = thread;
		return url || thread ? patch : undefined;
	}
	if (values.provider === 'slack') {
		const patch: SlackCredentialsPatch = { provider: 'slack' };
		const url = trimmed(values.slackUrl);
		if (url) patch.url = url;
		return url ? patch : undefined;
	}
	const patch: PushoverCredentialsPatch = { provider: 'pushover' };
	const token = trimmed(values.pushoverAppToken);
	const key = trimmed(values.pushoverUserKey);
	if (token) patch.app_token = token;
	if (key) patch.user_key = key;
	if (values.pushoverPriority !== null) patch.priority = values.pushoverPriority;
	return token || key || values.pushoverPriority !== null ? patch : undefined;
}

/**
 * PATCH body. Keep-on-empty: `credentials` is sent only when at least one
 * credential input holds a value, and then only the non-empty keys (plus the
 * required `provider`). An empty input is never sent as "" or null.
 */
export function buildUpdatePayload(
	values: DestinationFormValues,
	original: Pick<DestinationSchema, 'include_attendee_names' | 'attendee_names_terms_current'>
): DestinationUpdateSchema {
	const payload: DestinationUpdateSchema = {
		name: trimmed(values.name),
		event_types: values.eventTypes,
		summary_cadence: values.summaryCadence,
		summary_hour: values.summaryHour,
		send_empty_summary: values.sendEmptySummary,
		include_attendee_names: values.includeAttendeeNames
	};
	const credentials = buildCredentialsPatch(values);
	if (credentials) payload.credentials = credentials;
	if (values.timezone) payload.timezone = values.timezone;
	const needsTerms =
		values.includeAttendeeNames &&
		(!original.include_attendee_names || original.attendee_names_terms_current === false);
	if (needsTerms && values.acceptTermsVersion) {
		payload.accept_attendee_names_terms_version = values.acceptTermsVersion;
	}
	return payload;
}

export type EventTypeGroupId = 'sales' | 'attendance' | 'community' | 'other';

const EVENT_TYPE_GROUPS: Record<Exclude<EventTypeGroupId, 'other'>, readonly string[]> = {
	sales: [
		'ticket.sold',
		'ticket.cancelled',
		'ticket.refunded',
		'payment.disputed',
		'series_pass.sold'
	],
	attendance: ['rsvp.updated'],
	community: ['membership.request_created', 'contact_message.received']
};

const GROUP_ORDER: EventTypeGroupId[] = ['sales', 'attendance', 'community', 'other'];

export type EventTypeGroup = { id: EventTypeGroupId; types: string[] };

/** Group the API's event types for the checklist. Unknown types land in "other". */
export function groupEventTypes(types: string[]): EventTypeGroup[] {
	const buckets: Record<EventTypeGroupId, string[]> = {
		sales: [],
		attendance: [],
		community: [],
		other: []
	};
	for (const type of types) {
		const known = (Object.keys(EVENT_TYPE_GROUPS) as Array<keyof typeof EVENT_TYPE_GROUPS>).find(
			(id) => EVENT_TYPE_GROUPS[id].includes(type)
		);
		buckets[known ?? 'other'].push(type);
	}
	return GROUP_ORDER.map((id) => ({ id, types: buckets[id] })).filter((g) => g.types.length > 0);
}

export type DestinationHealth =
	'active' | 'failing' | 'paused' | 'disabled_by_you' | 'disabled_by_revel' | 'auto_disabled';

export function destinationHealth(d: DestinationSchema, now: Date): DestinationHealth {
	if (d.enabled === false) {
		if (d.disabled_reason === DISABLED_BY_ORG_REASON) return 'disabled_by_you';
		if (d.disabled_reason === DISABLED_BY_ADMIN_REASON) return 'disabled_by_revel';
		return 'auto_disabled';
	}
	if (d.paused_until && new Date(d.paused_until).getTime() > now.getTime()) return 'paused';
	if ((d.consecutive_failures ?? 0) > 0) return 'failing';
	return 'active';
}

/** The three inputs the API cannot take back: Revel pausing wins over everything. */
export function isLockedByRevel(d: DestinationSchema): boolean {
	return d.enabled === false && d.disabled_reason === DISABLED_BY_ADMIN_REASON;
}

/**
 * True while an ownership transfer holds the destination for the new owner's
 * review. A Revel lock wins: while it is on, nobody (the owner neither) can
 * enable, so the review state is not shown. Driven by the API flag, never by
 * the reason string.
 */
export function isAwaitingOwnerReview(d: DestinationSchema): boolean {
	return d.owner_review_required === true && !isLockedByRevel(d);
}

/** Staff cannot enable, test or edit a destination that waits for the owner's review. */
export function isBlockedForStaff(d: DestinationSchema, isOwner: boolean): boolean {
	return !isOwner && isAwaitingOwnerReview(d);
}

export type FormField =
	| 'name'
	| 'event_types'
	| 'summary_cadence'
	| 'summary_hour'
	| 'timezone'
	| 'send_empty_summary'
	| 'include_attendee_names'
	| 'credentials'
	| 'discord_url'
	| 'discord_thread_id'
	| 'slack_url'
	| 'pushover_app_token'
	| 'pushover_user_key'
	| 'pushover_priority';

export type FieldIssueKey =
	| 'invalid_credentials'
	| 'invalid_event_types'
	| 'attendee_names_terms_required'
	| 'attendee_names_unavailable'
	| 'validation';

/** A per-field issue. Components translate `key`; server text is never copied. */
export type FieldIssue = { key: FieldIssueKey };

export type FormErrorKind =
	| 'limit'
	| 'mismatch'
	| 'operator'
	| 'owner_review'
	| 'changed'
	| 'unavailable'
	| 'forbidden'
	| 'disabled_feature'
	| 'not_found'
	| 'throttled'
	| 'unknown';

export type MappedWebhookError = {
	fieldErrors: Partial<Record<FormField, FieldIssue[]>>;
	formError: { kind: FormErrorKind } | null;
};

/** Thrown by the pages' query/mutation functions so the status survives. */
export class WebhookApiError extends Error {
	readonly status: number | undefined;
	readonly body: unknown;
	constructor(status: number | undefined, body: unknown) {
		super('webhook api error');
		this.name = 'WebhookApiError';
		this.status = status;
		this.body = body;
	}
}

const CREDENTIAL_FIELDS: Record<WebhookProvider, FormField[]> = {
	discord: ['discord_url', 'discord_thread_id'],
	slack: ['slack_url'],
	pushover: ['pushover_app_token', 'pushover_user_key']
};

const LOC_TO_FIELD: Record<string, FormField> = {
	name: 'name',
	event_types: 'event_types',
	summary_cadence: 'summary_cadence',
	summary_hour: 'summary_hour',
	timezone: 'timezone',
	send_empty_summary: 'send_empty_summary',
	include_attendee_names: 'include_attendee_names',
	accept_attendee_names_terms_version: 'include_attendee_names',
	'credentials.thread_id': 'discord_thread_id',
	'credentials.app_token': 'pushover_app_token',
	'credentials.user_key': 'pushover_user_key',
	'credentials.priority': 'pushover_priority'
};

function addIssue(out: MappedWebhookError, field: FormField, issue: FieldIssue): void {
	out.fieldErrors[field] = [...(out.fieldErrors[field] ?? []), issue];
}

function asRecord(v: unknown): Record<string, unknown> | null {
	return typeof v === 'object' && v !== null ? (v as Record<string, unknown>) : null;
}

/**
 * Turn an API failure into field errors and/or a form-level error. Never copies
 * a credential value: for credential fields only a fixed key is returned, never
 * the server's text. `error` may be a {@link WebhookApiError}, a raw response
 * body, or anything else.
 */
export function mapWebhookError(
	error: unknown,
	opts: { provider?: WebhookProvider } = {}
): MappedWebhookError {
	const out: MappedWebhookError = { fieldErrors: {}, formError: null };
	const rec = asRecord(error);
	const status = typeof rec?.status === 'number' ? rec.status : undefined;
	const body = asRecord(rec && 'body' in rec ? rec.body : rec);
	const code = typeof body?.code === 'string' ? body.code : undefined;

	if (isImpersonatedSessionError(body)) {
		out.formError = { kind: 'forbidden' };
		return out;
	}

	switch (code) {
		case 'invalid_credentials': {
			const fields = opts.provider ? CREDENTIAL_FIELDS[opts.provider] : (['credentials'] as const);
			for (const f of fields) addIssue(out, f, { key: 'invalid_credentials' });
			return out;
		}
		case 'invalid_event_types':
			addIssue(out, 'event_types', { key: 'invalid_event_types' });
			return out;
		case 'attendee_names_terms_required':
		case 'attendee_names_unavailable':
			addIssue(out, 'include_attendee_names', { key: code });
			return out;
		case 'destination_limit_reached':
			out.formError = { kind: 'limit' };
			return out;
		case 'provider_mismatch':
			out.formError = { kind: 'mismatch' };
			return out;
		case 'disabled_by_operator':
			out.formError = { kind: 'operator' };
			return out;
		case 'owner_review_required':
			out.formError = { kind: 'owner_review' };
			return out;
		case 'destination_changed':
			out.formError = { kind: 'changed' };
			return out;
		case 'credentials_check_unavailable':
			out.formError = { kind: 'unavailable' };
			return out;
		case 'org_webhooks_disabled':
			out.formError = { kind: 'disabled_feature' };
			return out;
	}

	if (status === 422 && Array.isArray(body?.detail)) {
		for (const raw of body.detail as unknown[]) {
			const item = asRecord(raw);
			if (!item || !Array.isArray(item.loc)) continue;
			// Ninja prefixes the path with `body` and the handler's parameter name.
			const loc = (item.loc as unknown[])
				.map(String)
				.filter((p, i) => !(i < 2 && (p === 'body' || p === 'payload' || p === 'data')));
			// Discriminated unions add the tag to the path: credentials.discord.url.
			const path = loc.filter((p) => !(PROVIDERS as readonly string[]).includes(p)).join('.');
			// `credentials.url` belongs to Discord or Slack: take the union tag from the
			// path when ninja includes it, else the provider the form is for.
			const tag = loc.find((p): p is WebhookProvider => isSupportedProvider(p)) ?? opts.provider;
			const urlField: FormField | null =
				path === 'credentials.url'
					? tag === 'slack'
						? 'slack_url'
						: tag === 'discord'
							? 'discord_url'
							: null
					: null;
			const field =
				urlField ?? LOC_TO_FIELD[path] ?? (path.startsWith('credentials') ? 'credentials' : null);
			if (!field) continue;
			// Never copy the server's (English, pydantic) text: the UI shows a localized message.
			addIssue(out, field, { key: 'validation' });
		}
		if (Object.keys(out.fieldErrors).length === 0) out.formError = { kind: 'unknown' };
		return out;
	}

	if (status === 403) out.formError = { kind: 'forbidden' };
	else if (status === 404) out.formError = { kind: 'not_found' };
	else if (status === 429) out.formError = { kind: 'throttled' };
	else if (status === 409) out.formError = { kind: 'changed' };
	else if (status === 503) out.formError = { kind: 'unavailable' };
	else out.formError = { kind: 'unknown' };
	return out;
}

export type TestResultKind = 'ok' | 'gone' | 'rate_limited' | 'unreachable' | 'other';

export function testResultKind(r: TestSendResultSchema): TestResultKind {
	if (r.ok) return 'ok';
	const cls = r.error_class ?? '';
	if (['http_401', 'http_403', 'http_404', 'http_410'].includes(cls)) return 'gone';
	if (cls === 'http_429') return 'rate_limited';
	if (/timeout|connect|unresolvable|blocked|network|ssl/i.test(cls)) return 'unreachable';
	return 'other';
}
