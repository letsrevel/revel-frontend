/**
 * A failed scan whose reason is safe and useful to show staff. `QrCameraScanner`
 * shows `message` for these; any other error keeps its generic "could not
 * process" text, so callers that throw plain errors (Verify members) are unchanged.
 */
export class ScanError extends Error {
	constructor(message: string, options?: { cause?: unknown }) {
		super(message, options);
		this.name = 'ScanError';
	}
}
