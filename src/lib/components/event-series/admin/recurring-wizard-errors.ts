import * as m from '$lib/paraglide/messages.js';
import { extractValidationErrors, isErrorDetail } from '$lib/utils/api-error-detail';
import { fieldErrorTexts } from '$lib/components/events/admin/editor/save-errors';

/** The fields of the recurrence step: the series settings and the recurrence rule. */
const RECURRENCE_STEP_FIELDS: readonly string[] = [
	'series_name',
	'series_description',
	'auto_publish',
	'generation_window_weeks',
	'frequency',
	'interval',
	'weekdays',
	'monthly_type',
	'day_of_month',
	'nth_weekday',
	'weekday',
	'dtstart',
	'until',
	'count',
	'timezone'
];

/** Django's key for an error of no single field, for example a duplicate series name. */
const NON_FIELD_KEY = '__all__';

/** One `{loc, msg}` entry of an `errors` list, with `loc` joined to a dotted path. */
function listEntry(entry: unknown): { path: string; msg: string } | null {
	if (!entry || typeof entry !== 'object' || !('msg' in entry)) return null;
	const { msg } = entry;
	if (typeof msg !== 'string') return null;
	const loc = 'loc' in entry && Array.isArray(entry.loc) ? entry.loc : [];
	return { path: loc.filter((part) => part !== 'body').join('.'), msg };
}

function errorList(payload: unknown): unknown[] | null {
	if (!payload || typeof payload !== 'object' || !('errors' in payload)) return null;
	return Array.isArray(payload.errors) ? payload.errors : null;
}

/** The banner text of a refused create: the backend's own where it gives one. */
export function recurringErrorMessage(payload: unknown): string {
	if (isErrorDetail(payload)) return payload.detail;
	const list = errorList(payload);
	const text = list ? listEntry(list[0])?.msg : extractValidationErrors(payload);
	return text || m['recurringEvents.error.422Generic']();
}

/** The refusal per field, from either `errors` shape: a `{loc, msg}` list or a field map. */
export function recurringFieldErrors(payload: unknown): Record<string, string> {
	const list = errorList(payload);
	if (!list) return fieldErrorTexts(payload);
	const out: Record<string, string> = {};
	for (const item of list) {
		const entry = listEntry(item);
		if (entry?.path) out[entry.path] = entry.msg;
	}
	return out;
}

/**
 * Split the field errors between the two wizard steps. A non-field error belongs
 * to neither: only the banner shows it.
 */
export function splitRecurringErrors(fieldErrors: Record<string, string>): {
	event: Record<string, string>;
	recurrence: Record<string, string>;
} {
	const event: Record<string, string> = {};
	const recurrence: Record<string, string> = {};
	for (const [key, msg] of Object.entries(fieldErrors)) {
		if (key === NON_FIELD_KEY) continue;
		if (key.startsWith('event.')) event[key.slice('event.'.length)] = msg;
		else if (key.startsWith('recurrence.')) recurrence[key.slice('recurrence.'.length)] = msg;
		else if (RECURRENCE_STEP_FIELDS.includes(key)) recurrence[key] = msg;
		else event[key] = msg;
	}
	return { event, recurrence };
}
