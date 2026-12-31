import type {
	CheckboxErrorCode,
	CheckboxErrorSchema,
	EmailChangeErrorCode,
	CheckInWindowCode,
	CheckInWindowErrorSchema,
	DayMemberCheckInErrorSchema,
	DayMemberErrorCode,
	ErrorDetail,
	GuestActionErrorCode,
	GuestActionErrorSchema,
	GuestQuestionnaireErrorCode,
	GuestQuestionnaireErrorSchema,
	LinkTokenErrorCode,
	RequestValidationErrorItem,
	ResponseMessage,
	ValidationErrorResponse
} from '$lib/api/generated/types.gen';

/**
 * Runtime narrowing for the backend's error bodies (issue #653).
 *
 * Since backend PR #824 the OpenAPI error declarations are honest, so most
 * endpoints type their 4xx bodies as `ErrorDetail`, `ValidationErrorResponse`,
 * or an `anyOf` union of the two. A union has to be *probed* before it is read —
 * `err.detail` on a `ValidationErrorResponse` branch is `undefined`, and reading
 * it unnarrowed is exactly the silent blank-error bug this module exists to
 * prevent. Every guard here is a real predicate: no casts, no `any`.
 *
 * Three shapes arrive in practice:
 *
 * - `{ detail: string }` — `ErrorDetail`, django-ninja's domain refusals.
 * - `{ errors: { field: [msg, …] } }` — `ValidationErrorResponse`, model-level
 *   validation. Values are `string | string[]` per the generated schema.
 * - `{ detail: [{ msg, loc, type }, …] }` — django-ninja's **request**-validation
 *   422, generated as `RequestValidationError`. `detail` is a LIST, not a string,
 *   and it is *not* `ErrorDetail`. Any code doing `String(err.detail)` on one
 *   renders `[object Object]`; any code doing `err.detail.toLowerCase()` throws.
 *   Backend #826 now declares this 422 on every parameterised operation, so the
 *   schema no longer hides it — but the runtime guard still earns its keep: an
 *   operation with no path/query/body params declares no 422 at all, and the
 *   four domain-422 routes declare an `anyOf` that must be probed before it is
 *   read.
 *
 * A fourth, `{ message: string }` (`ResponseMessage`), is a genuine error body
 * on exactly two endpoints — `POST /events/claim-invitation/{token}` and
 * `POST /organizations/claim-invitation/{token}` — plus assorted 2xx bodies.
 * Everywhere else its declaration was a lie and `.message` was already
 * `undefined` at runtime, so it is probed last.
 */

/**
 * One entry of django-ninja's request-validation 422 `detail` list.
 *
 * Derived from the generated `RequestValidationErrorItem` (backend #826) rather
 * than hand-written, so a backend rename lands here as a compile error — same
 * rule as `GuestActionErrorCode` below. `Partial` is deliberate and is NOT a
 * disagreement with the schema: the guard below only verifies `msg`, so
 * promising callers a required `loc`/`type` would make the narrowing a lie.
 * Widen the guard first if a caller ever needs to read those.
 */
export type RequestValidationItem = Partial<RequestValidationErrorItem> & { msg: string };

function asRecord(value: unknown): Record<string, unknown> | null {
	return value && typeof value === 'object' && !Array.isArray(value)
		? (value as Record<string, unknown>)
		: null;
}

function nonEmptyString(value: unknown): value is string {
	return typeof value === 'string' && value.trim() !== '';
}

/**
 * Is this the `{ detail: string }` body? Rejects the 422 list shape, which is a
 * different schema that happens to share the key.
 */
export function isErrorDetail(value: unknown): value is ErrorDetail {
	const body = asRecord(value);
	return body !== null && nonEmptyString(body.detail);
}

/**
 * The values `GuestActionErrorSchema.code` may carry, typed against the
 * generated union rather than written as bare strings, so a backend rename
 * lands as a compile error here instead of as a silently never-matching
 * predicate (same rule as `isSubscriptionActivationPending`).
 */
const GUEST_ACTION_ERROR_CODES: readonly GuestActionErrorCode[] = [
	'guest_account_exists',
	'guest_cart_too_large',
	'guest_cart_expired'
];

/**
 * Is this one of the guest-flow 400s that carry a machine-readable `code`
 * (backend #952 — `guest_account_exists` / `guest_cart_too_large`; #2118 —
 * `guest_cart_expired`)?
 *
 * Keyed strictly on `code`: the sibling `detail` is translated and must never
 * be matched on. A code this client does not know yet returns `false` on
 * purpose, so a grown backend enum degrades to the verbatim `detail` instead
 * of mis-narrowing.
 */
export function isGuestActionError(value: unknown): value is GuestActionErrorSchema {
	const body = asRecord(value);
	return (
		body !== null &&
		nonEmptyString(body.detail) &&
		// Widen the known-codes list to compare against an unknown value — the
		// value itself is never asserted (this module's no-casts rule).
		(GUEST_ACTION_ERROR_CODES as readonly unknown[]).includes(body.code)
	);
}

const GUEST_QUESTIONNAIRE_ERROR_CODES: readonly GuestQuestionnaireErrorCode[] = [
	'guest_questionnaires_closed',
	'guest_questionnaires_deadline_passed',
	'guest_questionnaires_expired',
	'guest_questionnaire_refused'
];

/**
 * Is this a refusal of the answers of a guest (backend #2118)? Keyed on `code`
 * only, like `isGuestActionError`: `detail` is translated.
 */
export function isGuestQuestionnaireError(value: unknown): value is GuestQuestionnaireErrorSchema {
	const body = asRecord(value);
	return (
		body !== null &&
		nonEmptyString(body.detail) &&
		(GUEST_QUESTIONNAIRE_ERROR_CODES as readonly unknown[]).includes(body.code)
	);
}

const CHECKBOX_ERROR_CODES: readonly CheckboxErrorCode[] = [
	'checkbox_required',
	'checkbox_duplicate',
	'checkbox_changed'
];

/**
 * Is this a refusal of a purchase or RSVP because of its checkbox answers
 * (backend #2071)? The same statuses carry other bodies too, so only `code`
 * decides. The sibling `detail` is translated and must never be matched on.
 */
export function isCheckboxError(value: unknown): value is CheckboxErrorSchema {
	const body = asRecord(value);
	return (
		body !== null &&
		nonEmptyString(body.detail) &&
		(CHECKBOX_ERROR_CODES as readonly unknown[]).includes(body.code) &&
		Array.isArray(body.checkbox_ids) &&
		body.checkbox_ids.every((id) => typeof id === 'string')
	);
}

const CHECK_IN_WINDOW_CODES: readonly CheckInWindowCode[] = [
	'check_in_not_open',
	'check_in_closed'
];

/**
 * Is this the check-in 400 for a scan outside the tier's check-in window
 * (`check_in_not_open` / `check_in_closed`)? It carries the window bounds so the
 * UI can offer "check in anyway". Keyed strictly on `code`: the sibling `detail`
 * is translated and must never be matched on. An unknown code returns `false`.
 */
export function isCheckInWindowError(value: unknown): value is CheckInWindowErrorSchema {
	const body = asRecord(value);
	return (
		body !== null &&
		nonEmptyString(body.detail) &&
		nonEmptyString(body.opens_at) &&
		nonEmptyString(body.closes_at) &&
		(CHECK_IN_WINDOW_CODES as readonly unknown[]).includes(body.code)
	);
}

/** The refusals of a check-in that staff can answer with a choice. */
export type DayMemberCheckInCode = Extract<
	DayMemberErrorCode,
	'day_member_confirm_person' | 'day_member_missing' | 'day_member_not_informed'
>;

const DAY_MEMBER_CHECK_IN_CODES: readonly DayMemberCheckInCode[] = [
	'day_member_confirm_person',
	'day_member_missing',
	'day_member_not_informed'
];

/**
 * Is this the check-in 409 about the person of a day membership ticket? Keyed on
 * `code`; an unknown code returns `false`. "Confirm this person" without a name is
 * not answerable, so it returns `false` too and the caller shows the `detail`.
 */
export function isDayMemberCheckInError(
	value: unknown
): value is DayMemberCheckInErrorSchema & { code: DayMemberCheckInCode } {
	const body = asRecord(value);
	return (
		body !== null &&
		nonEmptyString(body.detail) &&
		(DAY_MEMBER_CHECK_IN_CODES as readonly unknown[]).includes(body.code) &&
		(body.code !== 'day_member_confirm_person' || nonEmptyString(body.full_name)) &&
		(body.texts === undefined ||
			(Array.isArray(body.texts) && body.texts.every((text) => typeof text === 'string')))
	);
}

/**
 * The values `LinkTokenErrorSchema.code` may carry (backend #1373: the 400 of
 * every emailed-link endpoint: verify, password reset, email-change confirm,
 * delete-confirm, org contact-email verify, unsubscribe, one-click). Typed
 * against the generated union so a backend rename is a compile error here.
 */
const LINK_TOKEN_ERROR_CODES: readonly LinkTokenErrorCode[] = ['invalid_token', 'token_expired'];

/**
 * The machine-readable `code` of a link-token 400, or `undefined` when the body
 * is not one: a plain `ErrorDetail` (blacklisted token, email changed, org
 * mismatch), a network failure, or a code this client does not know yet. Callers
 * branch on the result and fall back to `backendMessage(body)` for `undefined`.
 * Never match on the sibling `detail`: it is translated.
 */
export function linkTokenErrorCode(body: unknown): LinkTokenErrorCode | undefined {
	const record = asRecord(body);
	if (record === null) return undefined;
	return LINK_TOKEN_ERROR_CODES.find((code) => code === record.code);
}

/**
 * The values `EmailChangeErrorSchema.code` may carry (backend #1375: the 400 of
 * `POST /account/email-change-confirm`; `email_taken` covers the pre-check and
 * the lost race). Typed against the generated union.
 */
const EMAIL_CHANGE_ERROR_CODES: readonly EmailChangeErrorCode[] = [
	'email_taken',
	'email_change_superseded'
];

/**
 * The machine-readable `code` of an email-change-confirm 400, or `undefined`
 * (link-token codes, code-less details, unknown future codes).
 */
export function emailChangeErrorCode(body: unknown): EmailChangeErrorCode | undefined {
	const record = asRecord(body);
	if (record === null) return undefined;
	return EMAIL_CHANGE_ERROR_CODES.find((code) => code === record.code);
}

/**
 * Prefixes of the pre-#1373 `"Invalid token: {exception}"` detail in each
 * locale. A rollback or an older backend still sends it code-less, and the text
 * after the prefix is a raw exception message that must never reach the user.
 * Only a fallback: `code` stays the primary signal.
 */
const LEGACY_INVALID_TOKEN_PREFIXES = [
	'Invalid token:',
	'Ungültiger Token:',
	'Jeton invalide :',
	'Token non valido:',
	'Token no válido:',
	'Token inválido:'
];

/** Is this the legacy code-less "Invalid token: <exception text>" detail? */
export function isLegacyInvalidTokenDetail(detail: string | null): boolean {
	return detail !== null && LEGACY_INVALID_TOKEN_PREFIXES.some((p) => detail.startsWith(p));
}

/** Why an emailed link was refused, for UIs that swap to a dead-link state. */
export interface LinkTokenRejection {
	/** Typed reason; `undefined` for a code-less refusal. */
	code: LinkTokenErrorCode | undefined;
	/** The backend's own message (only meaningful when `code` is undefined). */
	detail: string | null;
}

/** Read a link-token refusal out of an SDK error body. */
export function linkTokenRejection(body: unknown): LinkTokenRejection {
	const code = linkTokenErrorCode(body);
	if (code) return { code, detail: backendMessage(body) };
	const detail = backendMessage(body);
	// Older backend / rollback: treat the legacy prefix as invalid_token and drop
	// the raw exception text.
	if (isLegacyInvalidTokenDetail(detail)) return { code: 'invalid_token', detail: null };
	return { code: undefined, detail };
}

/** Like {@link linkTokenRejection}, but only a 400 is a link-token refusal. */
export function linkTokenRejectionFor(
	status: number | undefined,
	body: unknown
): LinkTokenRejection {
	return status === 400 ? linkTokenRejection(body) : { code: undefined, detail: null };
}

/**
 * Is this django-ninja's request-validation 422, whose `detail` is a list of
 * `{ msg, loc, type }` objects rather than a string?
 */
export function isRequestValidationError(
	value: unknown
): value is { detail: RequestValidationItem[] } {
	const body = asRecord(value);
	if (!body || !Array.isArray(body.detail) || body.detail.length === 0) return false;
	// EVERY entry must be a readable item, not merely one of them: the predicate
	// promises callers a `RequestValidationItem[]` they can iterate, so a mixed
	// array would make the narrowing a lie — the exact failure mode this module
	// exists to prevent.
	return body.detail.every((item) => {
		const entry = asRecord(item);
		return entry !== null && nonEmptyString(entry.msg);
	});
}

/**
 * Is this the `{ errors: { field: [msg, …] } }` model-validation body?
 *
 * EVERY value must match the declared `string | string[]`, not merely one of
 * them — the predicate promises callers a `ValidationErrorResponse` they can
 * iterate. At least one value must also be readable, so an all-blank map falls
 * through to the caller's own copy instead of rendering as an empty string.
 */
export function isValidationErrorResponse(value: unknown): value is ValidationErrorResponse {
	const body = asRecord(value);
	const errors = body ? asRecord(body.errors) : null;
	if (!errors) return false;
	const values = Object.values(errors);
	if (values.length === 0) return false;
	const wellFormed = values.every(
		(v) => typeof v === 'string' || (Array.isArray(v) && v.every((e) => typeof e === 'string'))
	);
	return (
		wellFormed &&
		values.some((v) => nonEmptyString(v) || (Array.isArray(v) && v.some(nonEmptyString)))
	);
}

/**
 * Is this the `{ message: string }` body? Genuine only on the two
 * claim-invitation endpoints (and on 2xx `ResponseMessage` payloads).
 */
export function isResponseMessage(value: unknown): value is ResponseMessage {
	const body = asRecord(value);
	return body !== null && nonEmptyString(body.message);
}

/** Flatten a `ValidationErrorResponse` into one readable sentence. */
export function extractValidationErrors(error: unknown): string | null {
	if (!isValidationErrorResponse(error)) return null;
	const parts = Object.values(error.errors)
		.flatMap((v) => (Array.isArray(v) ? v : [v]))
		.filter(nonEmptyString);
	return parts.length > 0 ? parts.join(' ') : null;
}

/**
 * Extract the backend's human-readable `detail` from an SDK error envelope
 * (`response.error`) or any raw error body. Handles both `detail` shapes: the
 * plain `{ detail: string }` domain refusal and the request-validation 422
 * `{ detail: [{ msg }, …] }` list. Returns `null` when no readable detail is
 * present so the caller can fall back to a localized generic message.
 */
export function extractApiErrorDetail(error: unknown): string | null {
	if (isErrorDetail(error)) return error.detail;
	if (isRequestValidationError(error)) return error.detail.map((item) => item.msg).join(', ');
	return null;
}

/**
 * Best available human-readable text from any backend error body, probing the
 * shapes in order of how likely they are to be the real one:
 * `detail` (string or 422 list) → `errors` → `message`.
 *
 * `message` is probed last on purpose: it is genuine on only two endpoints, and
 * before backend #824 dozens of endpoints declared it while emitting `detail`.
 * Returns `null` when nothing readable is present so callers can fall back to
 * their own localized copy (house rule: fall back with `||` / `??`).
 */
export function backendMessage(error: unknown): string | null {
	return (
		extractApiErrorDetail(error) ??
		extractValidationErrors(error) ??
		(isResponseMessage(error) ? error.message : null)
	);
}
