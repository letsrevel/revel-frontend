import * as m from '$lib/paraglide/messages.js';
import { isInvitationRequiredBody } from '$lib/member-register/error-codes';
import { extractApiErrorDetail } from '$lib/utils/api-error-detail';

/**
 * Reason for a failed staff "RSVP on behalf" call, or undefined when there is none
 * (the toast title already says that the RSVP was not created). The backend refuses with a
 * stable `invitation_required` code when the account has no connection to the
 * organization yet (ADR-0020); branch on that code, never on the translated
 * `detail`, and fall back to the server detail otherwise.
 */
export function rsvpCreateErrorReason(error: unknown): string | undefined {
	if (isInvitationRequiredBody(error)) return m['attendeesAdmin.invitationRequired']();
	return extractApiErrorDetail(error) ?? undefined;
}
