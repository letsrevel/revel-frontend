/**
 * The "other person" of a day membership (#1611): view types, pure checks and
 * the texts of their errors. Used by the public tickets page, and later by the
 * checkout and the buyer's account.
 */
import * as m from '$lib/paraglide/messages.js';

export interface Person {
	fullName: string;
	email: string;
}

/** A ticket's person, as the buyer sees it. */
export interface DayMember {
	/** `waiting`, `needs_person`, `checked_in` or `cancelled`; a newer backend may add states. */
	state: string;
	fullName: string | null;
	email: string | null;
	/** `queued`, `sent` or `not_sent`. */
	emailStatus: string | null;
	canChange: boolean;
	changesLeft: number;
}

export const NAME_MAX_LENGTH = 100;

export type PersonErrorCode =
	| 'name_required'
	| 'name_invalid'
	| 'email_required'
	| 'email_invalid'
	| 'duplicate'
	| 'is_buyer'
	| 'declined'
	| 'limit'
	| 'not_allowed'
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

const emailKey = (email: string): string => email.trim().toLowerCase();

/** True when a save would change nothing: the backend then sends no email. */
export function isSamePerson(
	person: Person,
	stored: { fullName: string | null; email: string | null }
): boolean {
	if (stored.fullName === null || stored.email === null) return false;
	const typed = normalizePerson(person);
	const current = normalizePerson({ fullName: stored.fullName, email: stored.email });
	return typed.fullName === current.fullName && emailKey(typed.email) === emailKey(current.email);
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

export interface PersonListError {
	/** Position of the refused person in the list. */
	index: number;
	error: 'duplicate' | 'is_buyer';
}

/**
 * The first person whose email is the buyer's own or is used before in the
 * list. Empty emails are left to `checkPerson`.
 */
export function checkPersonList(
	persons: readonly Person[],
	buyerEmail: string | null | undefined
): PersonListError | null {
	const buyer = emailKey(buyerEmail ?? '');
	const seen = new Set<string>();

	for (const [index, person] of persons.entries()) {
		const email = emailKey(person.email);
		if (!email) continue;
		if (email === buyer) return { index, error: 'is_buyer' };
		if (seen.has(email)) return { index, error: 'duplicate' };
		seen.add(email);
	}
	return null;
}

const ERROR_TEXTS: Record<PersonErrorCode, () => string> = {
	name_required: () => m['dayMember.errorNameRequired'](),
	name_invalid: () => m['dayMember.errorNameInvalid'](),
	email_required: () => m['dayMember.errorEmailRequired'](),
	email_invalid: () => m['dayMember.errorEmailInvalid'](),
	duplicate: () => m['dayMember.errorDuplicate'](),
	is_buyer: () => m['dayMember.errorIsBuyer'](),
	declined: () => m['dayMember.errorDeclined'](),
	limit: () => m['dayMember.errorLimit'](),
	not_allowed: () => m['dayMember.errorNotAllowed'](),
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
	return name ? m['dayMember.ticketFor']({ name }) : m['dayMember.buyerPageTitle']();
}

/** API codes and the field where each one belongs. */
const API_ERRORS: Record<string, PersonErrors> = {
	day_member_required: { fullName: 'name_required' },
	day_member_not_allowed: { form: 'not_allowed' },
	day_member_duplicate: { email: 'duplicate' },
	day_member_is_buyer: { email: 'is_buyer' },
	day_member_declined: { email: 'declined' },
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
