/** Wire (API) to view types of the person of a ticket (#1611). */
import type { BuyerDayMemberSchema } from '$lib/api/generated/types.gen';
import type { DayMember, PersonErrors } from './person';

export function toDayMember(wire: BuyerDayMemberSchema | null | undefined): DayMember | null {
	if (!wire) return null;
	return {
		state: wire.state,
		fullName: wire.full_name ?? null,
		email: wire.email ?? null,
		emailStatus: wire.email_status ?? null,
		canChange: wire.can_change,
		changesLeft: wire.changes_left
	};
}

/** Which fields a Django Ninja 422 names. */
export function validationErrors(body: unknown): PersonErrors {
	const detail = (body as { detail?: unknown } | null | undefined)?.detail;
	const errors: PersonErrors = {};
	for (const item of Array.isArray(detail) ? detail : []) {
		const loc = (item as { loc?: unknown } | null)?.loc;
		const field = Array.isArray(loc) ? loc.at(-1) : undefined;
		if (field === 'full_name') errors.fullName = 'name_invalid';
		if (field === 'email') errors.email = 'email_invalid';
	}
	return errors.fullName || errors.email ? errors : { form: 'save_failed' };
}
