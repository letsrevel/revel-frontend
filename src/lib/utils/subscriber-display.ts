import * as m from '$lib/paraglide/messages.js';

/** The fields of a subscription or payment row that identify its subscriber. */
export interface SubscriberFields {
	user_display_name?: string | null;
	user_email?: string | null;
}

/**
 * Name to show for the subscriber of a row: the trimmed display name, else the
 * email, else the translated "No account" label. Never empty.
 */
export function subscriberLabel(row: SubscriberFields): string {
	const name = row.user_display_name?.trim();
	if (name) return name;
	const email = row.user_email?.trim();
	if (email) return email;
	return m['memberRegister.badgeNoAccount']();
}

/**
 * The email for a secondary line, or null when it is missing or the label
 * already is the email (so the same text is not printed twice).
 */
export function subscriberSecondaryEmail(row: SubscriberFields): string | null {
	const email = row.user_email?.trim();
	if (!email) return null;
	return subscriberLabel(row) === email ? null : email;
}

/** A row opened on a member-register entry that has no account. */
export function isAccountless(row: {
	user_id?: string | null;
	record_id?: string | null;
}): boolean {
	return !row.user_id && !!row.record_id;
}

/** `isAccountless` for the union of subscription types, where `record_id` may not exist. */
export function isAccountlessSubscription(sub: object): boolean {
	return (
		'record_id' in sub &&
		isAccountless(sub as { user_id?: string | null; record_id?: string | null })
	);
}
