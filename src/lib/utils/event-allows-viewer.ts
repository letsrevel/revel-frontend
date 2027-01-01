import { isEligibility, type UserEventStatus } from './eligibility';

/**
 * False only when my-status says that the event refuses this viewer (#1574).
 * No status (signed out) and the ticket-holder shape count as allowed.
 * The ticket cards and the seating map both ask this.
 */
export function eventAllowsViewer(status: UserEventStatus | null | undefined): boolean {
	if (!status || !isEligibility(status)) return true;
	return status.allowed;
}
