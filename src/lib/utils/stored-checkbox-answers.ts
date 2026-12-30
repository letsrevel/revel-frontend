/**
 * The checkbox answers that were stored with a ticket, an RSVP or a member
 * register entry (#1610), and the calls that read them for staff. The list rows
 * never carry the texts: each load asks for one item.
 */
import { eventadminrsvpsGetRsvp, eventadminticketsGetTicket } from '$lib/api/generated/sdk.gen';
import type {
	CheckboxAnswerSchema,
	MembershipRecordAcceptanceMethod
} from '$lib/api/generated/types.gen';
import { getRecord } from '$lib/member-register/api';

export type StoredAnswer = CheckboxAnswerSchema & {
	/** Register entries only: each answer there has its own time. */
	answered_at?: string | null;
	/** Register entries only: taken with a check-in, not ticked by the person (#1611). */
	accepted_via?: MembershipRecordAcceptanceMethod | null;
};

export interface StoredAnswers {
	answers: StoredAnswer[];
	/** One time for all answers (ticket, RSVP). */
	answeredAt?: string | null;
}

interface ItemRef {
	eventId: string;
	id: string;
	accessToken: string | null | undefined;
}

interface DetailAnswers {
	checkbox_answers?: CheckboxAnswerSchema[] | null;
	checkbox_answered_at?: string | null;
}

function fromDetail(res: { error?: unknown; data?: DetailAnswers }): StoredAnswers {
	if (res.error || !res.data) throw new Error('Could not load the checkbox answers');
	return {
		answers: res.data.checkbox_answers ?? [],
		answeredAt: res.data.checkbox_answered_at
	};
}

export async function loadTicketAnswers(ref: ItemRef): Promise<StoredAnswers> {
	return fromDetail(
		await eventadminticketsGetTicket({
			path: { event_id: ref.eventId, ticket_id: ref.id },
			headers: { Authorization: `Bearer ${ref.accessToken}` }
		})
	);
}

export async function loadRsvpAnswers(ref: ItemRef): Promise<StoredAnswers> {
	return fromDetail(
		await eventadminrsvpsGetRsvp({
			path: { event_id: ref.eventId, rsvp_id: ref.id },
			headers: { Authorization: `Bearer ${ref.accessToken}` }
		})
	);
}

export async function loadRecordAnswers(ref: {
	slug: string;
	recordId: string;
	accessToken: string | null | undefined;
}): Promise<StoredAnswers> {
	const record = await getRecord(ref.slug, ref.accessToken, ref.recordId);
	return { answers: record.accepted_checkboxes };
}
