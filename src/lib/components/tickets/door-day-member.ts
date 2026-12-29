import * as m from '$lib/paraglide/messages.js';
import type {
	CheckInResponseSchema,
	DayMemberCheckInErrorSchema,
	DoorDayMemberSchema,
	TicketDayMemberSummarySchema
} from '$lib/api/generated/types.gen';
import type { DayMemberCheckInCode } from '$lib/utils/api-error-detail';
import { staffViewDisplayName } from '$lib/utils/user-display';

/**
 * The person of a ticket that somebody else bought. The flags come only with the
 * ticket detail and the check-in answer; a list row has the state and the name.
 */
export type DoorDayMember = TicketDayMemberSummarySchema &
	Partial<Pick<DoorDayMemberSchema, 'informed' | 'banned' | 'name_check'>>;

/**
 * A check-in refused because of the person of the ticket (409). Staff can answer it.
 * `message` is the code, not the text: an error message can end in a log, and the
 * text can hold the name. `silent` stops the generic toast of +layout.svelte.
 */
export class DayMemberCheckInError extends Error {
	readonly code: DayMemberCheckInCode;
	readonly fullName: string | null;
	readonly organizationName: string | null;
	readonly texts: readonly string[];
	readonly silent = true as const;
	/** Set for `day_member_confirm_person`; `undefined` = the answer does not say it. */
	readonly banned: boolean | undefined;

	constructor(body: DayMemberCheckInErrorSchema & { code: DayMemberCheckInCode }) {
		super(body.code);
		this.name = 'DayMemberCheckInError';
		this.code = body.code;
		this.banned = body.banned;
		this.fullName = body.full_name?.trim() || null;
		this.organizationName = body.organization_name?.trim() || null;
		this.texts = (body.texts ?? []).filter((text) => text.trim() !== '');
	}
}

/** The person's name. Without one, never the buyer's: that would be the wrong person. */
export function dayMemberName(
	person: Pick<DoorDayMember, 'full_name'>,
	fallback: string = m['staffCard.unknownUser']()
): string {
	return person.full_name?.trim() || fallback;
}

/** Who came in: the person of the ticket, else its holder. */
export function checkedInName(
	result: Pick<CheckInResponseSchema, 'user' | 'day_member'>,
	fallback?: string
): string {
	return result.day_member
		? dayMemberName(result.day_member, fallback)
		: staffViewDisplayName(result.user, fallback);
}

/** The holder line of a list row for another person. */
export function dayMemberRowLabel(person: DoorDayMember): string {
	const name = person.full_name?.trim();
	if (name) return m['dayMember.ticketFor']({ name });
	return person.state === 'missing'
		? m['dayMember.doorMissingTitle']()
		: m['staffCard.unknownUser']();
}

export function dayMemberBannedMessage(
	person: DoorDayMember,
	organizationName: string | null | undefined
): string {
	const organization = organizationName?.trim();
	return organization
		? m['dayMember.doorBanned']({ name: dayMemberName(person), organization })
		: m['memberStatus.banned']();
}

/** The title of a refusal; the one that asks for the name contains it. */
export function dayMemberRefusalTitle(error: DayMemberCheckInError): string {
	switch (error.code) {
		case 'day_member_confirm_person':
			return m['dayMember.doorConfirmTitle']({ name: error.fullName ?? '' });
		case 'day_member_missing':
			return m['dayMember.doorMissingTitle']();
		case 'day_member_not_informed':
			return m['dayMember.doorNotInformedTitle']();
	}
}
