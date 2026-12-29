import * as m from '$lib/paraglide/messages.js';
import type { MembershipRecordAcceptanceMethod } from '$lib/api/generated/types.gen';
import { formatDateTime } from '$lib/utils/date';

/**
 * How a day membership was taken at the door, with the time, or `null`.
 * `check_in_staff` means that staff informed the person: it must never read as
 * an acceptance by them.
 */
export function acceptanceLine(
	method: MembershipRecordAcceptanceMethod | null | undefined,
	time: string | null | undefined
): string | null {
	if (!time) return null;
	switch (method) {
		case 'check_in':
			return m['dayMember.registerAcceptedCheckIn']({ date: formatDateTime(time) });
		case 'check_in_staff':
			return m['dayMember.registerInformedByStaff']({ date: formatDateTime(time) });
		default:
			return null;
	}
}
