// QR payload contract of the person's own code for a day membership ticket that
// somebody else bought. The backend records HOW the person came in: this code
// means the person showed it, the ticket id means the buyer's copy. So the code
// must reach the check-in endpoint as it was scanned, never as the ticket id.
export const DAY_MEMBER_QR_PREFIX = 'guest:';

/** Whether a scanned or typed code is a person's own code. */
export function isDayMemberCode(code: string): boolean {
	return code.trim().toLowerCase().startsWith(DAY_MEMBER_QR_PREFIX);
}

/** Clean a scanned or typed code for the wire (spaces, an autocorrected `Guest:`). */
export function normalizeDayMemberCode(code: string): string {
	const trimmed = code.trim();
	if (!isDayMemberCode(trimmed)) return trimmed;
	return DAY_MEMBER_QR_PREFIX + trimmed.slice(DAY_MEMBER_QR_PREFIX.length);
}
