import {
	backendMessage,
	extractValidationErrors,
	isValidationErrorResponse
} from '$lib/utils/api-error-detail';
import { extractFieldErrors } from '$lib/utils/errors';

/**
 * A save step refused by the backend. Its message is already the text to show:
 * the backend's own (translated) reason, or a localized fallback.
 */
export class SaveStepError extends Error {
	/**
	 * Set when the step was partly applied: the tags the server holds now. The caller makes
	 * them its saved state, so the next save diffs against what is really stored.
	 */
	readonly savedTags?: string[];
	/** The refusal's text per field, to show next to the inputs. */
	readonly fieldErrors?: Record<string, string>;

	constructor(
		message: string,
		options: { savedTags?: string[]; fieldErrors?: Record<string, string> } = {}
	) {
		super(message);
		this.name = 'SaveStepError';
		this.savedTags = options.savedTags;
		this.fieldErrors = options.fieldErrors;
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

/**
 * The text of each field of a 400 `{"errors": {field: [...]}}`; empty for any other body.
 * The guard keeps out the 422 `detail` list, whose paths are not form fields.
 */
export function fieldErrorTexts(error: unknown): Record<string, string> {
	if (!isValidationErrorResponse(error)) return {};
	return Object.fromEntries(
		extractFieldErrors(error)
			.map(({ field, messages }) => [field, messages.join(' ').trim()])
			.filter(([, text]) => text !== '')
	);
}
