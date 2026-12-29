/**
 * Day memberships for other people (#1611): a granting tier with a limit above 1
 * lets a buyer enter other people. The organizer confirms a notice for that once
 * per tier. The text and its version always come from the server.
 */
import { createQuery } from '@tanstack/svelte-query';
import { eventadmindaymembersGetNotice } from '$lib/api/generated/sdk.gen';
import type {
	DayMemberNoticeConfirmationSchema,
	DayMemberNoticeSchema
} from '$lib/api/generated/types.gen';
import { extractFieldErrors } from '$lib/utils/errors';
import { hasGrant } from './tier-grants';

export const LIMIT_INPUT_ID = 'tier-max-tickets-per-user';
export const NOTICE_SECTION_ID = 'day-member-notice';
export const NOTICE_CHECKBOX_ID = 'day-member-notice-confirm';

/** Is this error field the ticket limit's? (Its message renders at the input.) */
export function isLimitField(field: string): boolean {
	return field.split('.')[0] === 'max_tickets_per_user';
}

/** The `code` of a refused save, or ''. */
function errorCode(error: unknown): string {
	if (!error || typeof error !== 'object') return '';
	const { code } = error as { code?: unknown };
	return typeof code === 'string' ? code : '';
}

export interface DayMemberInputs {
	eventId: string;
	accessToken: string | null;
	grantId: string;
	/** Raw state of the limit input; a number input may hand back a number or null. */
	maxTickets: string | number | null | undefined;
	/** The stored confirmation that still counts: none when the stored limit is 1. */
	confirmation: DayMemberNoticeConfirmationSchema | null | undefined;
	saveError: unknown;
}

/** Call during component initialisation (creates a query). */
export function createTierDayMembers(inputs: () => DayMemberInputs) {
	/** The version the organizer ticked the box for. Never saved in a draft. */
	let tickedVersion = $state<string | null>(null);
	/** The server asked for a new confirmation: the stored one does not count. */
	let refused = $state(false);
	let limitMissing = $state(false);
	let tickMissing = $state(false);
	let contactRequired = $state(false);

	const granted = $derived(hasGrant(inputs().grantId));
	const limit = $derived(String(inputs().maxTickets ?? '').trim());
	const limitValid = $derived(/^\d+$/.test(limit) && Number(limit) >= 1);
	const showNotice = $derived(granted && limitValid && Number(limit) > 1);
	const confirmedAt = $derived(refused ? null : (inputs().confirmation?.confirmed_at ?? null));
	const needsTick = $derived(showNotice && !confirmedAt);

	const query = createQuery<DayMemberNoticeSchema>(() => ({
		queryKey: ['day-member-notice', inputs().eventId],
		queryFn: async () => {
			const { accessToken, eventId } = inputs();
			const res = await eventadmindaymembersGetNotice({
				path: { event_id: eventId },
				headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : undefined
			});
			if (res.error !== undefined || !res.data) throw new Error('Failed to load the notice');
			return res.data;
		},
		enabled: needsTick,
		// The text changes under the reader's eyes only when we ask for it again,
		// and nothing of it outlives the form.
		staleTime: Infinity,
		gcTime: 0
	}));

	/** The notice on the screen, or null while there is none to tick. */
	const notice = $derived(needsTick && !query.isError ? (query.data ?? null) : null);
	const ticked = $derived(!!notice && tickedVersion === notice.version);

	return {
		get granted() {
			return granted;
		},
		get showNotice() {
			return showNotice;
		},
		get confirmedAt() {
			return confirmedAt;
		},
		get notice() {
			return notice;
		},
		get loadFailed() {
			return query.isError;
		},
		get fetching() {
			return query.isFetching;
		},
		get ticked() {
			return ticked;
		},
		/** The notice is not the one the organizer saw or confirmed before. */
		get changed() {
			return needsTick && !ticked && (refused || tickedVersion !== null);
		},
		get tickMissing() {
			return tickMissing && needsTick && !ticked;
		},
		get contactRequired() {
			return contactRequired && showNotice;
		},
		/** The limit input has no usable value although the tier grants a membership. */
		get limitMissing() {
			return limitMissing && granted && !limitValid;
		},
		/** Server messages about the limit, or ''. */
		get limitServerError() {
			return extractFieldErrors(inputs().saveError)
				.filter(({ field }) => isLimitField(field))
				.flatMap(({ messages }) => messages)
				.join(' ');
		},
		/** The version to send: only the one on the screen, with its box ticked. */
		get version() {
			return ticked ? notice?.version : undefined;
		},
		setTicked(value: boolean): void {
			tickedVersion = value && notice ? notice.version : null;
			if (value) tickMissing = false;
		},
		retry(): void {
			void query.refetch();
		},
		/** Id of the element to focus when the save must not be sent, else null. */
		validate(): string | null {
			contactRequired = false;
			limitMissing = granted && !limitValid;
			if (limitMissing) return LIMIT_INPUT_ID;
			tickMissing = needsTick && !ticked;
			if (!tickMissing) return null;
			return notice ? NOTICE_CHECKBOX_ID : NOTICE_SECTION_ID;
		},
		saveFailed(error: unknown): void {
			const code = errorCode(error);
			if (code === 'day_member_contact_required') contactRequired = true;
			if (code !== 'day_member_notice_required') return;
			const reload = needsTick;
			refused = true;
			tickedVersion = null;
			// A query that only now turns on loads by itself.
			if (reload) void query.refetch();
		},
		/** Does the notice section already explain this refusal? */
		explains(error: unknown): boolean {
			const code = errorCode(error);
			return (
				showNotice &&
				(code === 'day_member_contact_required' || code === 'day_member_notice_required')
			);
		}
	};
}

export type TierDayMembers = ReturnType<typeof createTierDayMembers>;
