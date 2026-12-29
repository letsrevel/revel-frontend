/**
 * The "other person" of a day membership (#1611): view types, pure checks and
 * the texts of their errors. Used by the checkout and the buyer's account.
 */
import * as m from '$lib/paraglide/messages.js';

export interface Person {
	fullName: string;
	email: string;
}

export const NAME_MAX_LENGTH = 100;

export type PersonErrorCode =
	| 'name_required'
	| 'name_invalid'
	| 'email_required'
	| 'email_invalid'
	| 'duplicate'
	/** The other ticket is not in the cart: the buyer has it already. */
	| 'duplicate_held'
	| 'duplicate_held_guest'
	| 'is_buyer'
	| 'declined'
	/** The organizer does not admit this person. The text must not say why. */
	| 'refused'
	| 'limit'
	| 'not_allowed'
	/** The buyer has an account with an unverified email address. */
	| 'verify_email'
	| 'save_failed';

/** One error per place: the two fields, and `form` for a refusal that is about neither. */
export interface PersonErrors {
	fullName?: PersonErrorCode;
	email?: PersonErrorCode;
	form?: PersonErrorCode;
}

const NAME_PATTERN = /^(?=.*\p{L})[\p{L}\p{M} .'-]+$/u;
/** "x.com" or "J.Smith": mail clients make a link of it. "J.R. Smith" passes. */
const LINK_LIKE = /\.[\p{L}\p{M}]{2}/u;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/u;

/** The values to send: trimmed, with the typographic apostrophe as `'`. */
export function normalizePerson(person: Person): Person {
	return {
		fullName: person.fullName.replace(/\u2019/g, "'").trim(),
		email: person.email.trim()
	};
}

const DOT_INSENSITIVE_DOMAINS = new Set(['gmail.com', 'googlemail.com']);

/**
 * Two addresses with the same key reach the same mailbox. Exactly the rule of the
 * backend (`normalize_email_for_matching`): a "+tag" and, for Gmail, dots do not count.
 */
export function mailboxKey(email: string): string {
	const key = email.trim().toLowerCase();
	const at = key.lastIndexOf('@');
	const domain = key.slice(at + 1);
	if (at < 1 || !domain) return key;
	const local = key.slice(0, at).split('+')[0];
	return `${DOT_INSENSITIVE_DOMAINS.has(domain) ? local.replaceAll('.', '') : local}@${domain}`;
}

export function checkPerson(person: Person): PersonErrors {
	const { fullName, email } = normalizePerson(person);
	const errors: PersonErrors = {};

	if (!fullName) errors.fullName = 'name_required';
	// Count characters, not UTF-16 units.
	else if (
		[...fullName].length > NAME_MAX_LENGTH ||
		!NAME_PATTERN.test(fullName) ||
		LINK_LIKE.test(fullName)
	) {
		errors.fullName = 'name_invalid';
	}

	if (!email) errors.email = 'email_required';
	else if (!EMAIL_PATTERN.test(email)) errors.email = 'email_invalid';

	return errors;
}

export function hasPersonErrors(errors: PersonErrors): boolean {
	return !!(errors.fullName || errors.email || errors.form);
}

/** True when this is the buyer's own email. */
export function isBuyerEmail(email: string, buyerEmail: string | null | undefined): boolean {
	const key = mailboxKey(email);
	return !!key && key === mailboxKey(buyerEmail ?? '');
}

const ERROR_TEXTS: Record<PersonErrorCode, () => string> = {
	name_required: () => m['dayMember.errorNameRequired'](),
	name_invalid: () => m['dayMember.errorNameInvalid'](),
	email_required: () => m['dayMember.errorEmailRequired'](),
	email_invalid: () => m['dayMember.errorEmailInvalid'](),
	duplicate: () => m['dayMember.errorDuplicate'](),
	duplicate_held: () => m['dayMember.errorDuplicateHeld'](),
	duplicate_held_guest: () => m['dayMember.errorDuplicateHeldGuest'](),
	is_buyer: () => m['dayMember.errorIsBuyer'](),
	declined: () => m['dayMember.errorDeclined'](),
	refused: () => m['dayMember.errorRefused'](),
	limit: () => m['dayMember.errorLimit'](),
	not_allowed: () => m['dayMember.errorNotAllowed'](),
	verify_email: () => m['dayMember.errorVerifyEmail'](),
	save_failed: () => m['dayMember.errorSave']()
};

export function personErrorText(code: PersonErrorCode): string {
	return ERROR_TEXTS[code]();
}

/** The title of a shown ticket. For another person it must not say "your ticket". */
export function ticketTitle(
	ticket: { day_member?: { full_name?: string | null } | null },
	ownTitle: string
): string {
	if (!ticket.day_member) return ownTitle;
	const name = ticket.day_member.full_name;
	return name ? m['dayMember.ticketFor']({ name }) : m['dayMember.ticketForOther']();
}

/** API codes and the field where each one belongs. */
const API_ERRORS: Record<string, PersonErrors> = {
	day_member_required: { fullName: 'name_required' },
	day_member_not_allowed: { form: 'not_allowed' },
	day_member_duplicate: { email: 'duplicate' },
	day_member_is_buyer: { email: 'is_buyer' },
	day_member_declined: { email: 'declined' },
	day_member_refused: { form: 'refused' },
	day_member_limit: { form: 'limit' }
};

/** The field errors for an API `code`; `null` for an unknown code. */
export function apiPersonErrors(code: unknown): PersonErrors | null {
	if (typeof code !== 'string' || !Object.hasOwn(API_ERRORS, code)) return null;
	return { ...API_ERRORS[code] };
}

/** The text for an API `code`; `null` for an unknown code. */
export function apiErrorText(code: unknown): string | null {
	const errors = apiPersonErrors(code);
	const first = errors?.fullName ?? errors?.email ?? errors?.form;
	return first ? personErrorText(first) : null;
}
