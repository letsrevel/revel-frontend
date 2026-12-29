/** Refusals of the API to view types (#1611). */
import type { PersonErrors } from './person';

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
