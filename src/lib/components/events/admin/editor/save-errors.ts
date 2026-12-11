import { backendMessage, extractValidationErrors } from '$lib/utils/api-error-detail';

/**
 * A save step refused by the backend. Its message is already the text to show:
 * the backend's own (translated) reason, or a localized fallback.
 */
export class SaveStepError extends Error {
	constructor(message: string) {
		super(message);
		this.name = 'SaveStepError';
	}
}

/**
 * The text for a refused save (#1342): the field errors of a 400
 * (`{"errors": {"event_type": [...]}}`), else any other readable backend
 * message, else `fallback`.
 */
export function refusalMessage(error: unknown, fallback: string): string {
	return extractValidationErrors(error) ?? backendMessage(error) ?? fallback;
}
