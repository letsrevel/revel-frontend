/** An API-client result, as {@link isTemporaryFailure} reads it. */
export interface ApiDataResult {
	data?: unknown;
	error?: unknown;
	response?: Response;
}

/**
 * True when an API-client call failed in a way that says nothing about the
 * resource or the caller's rights, so that it can succeed a moment later: no
 * response at all, a 429, a 5xx, or a success without data. Any other 4xx is a
 * refusal and returns false. The client never throws for these, and `error` can
 * be `{}`, so test the result with this and not with `try/catch` or `error`.
 */
export function isTemporaryFailure(result: ApiDataResult): boolean {
	const status = result.response?.status;
	if (status === 429) return true;
	if (status !== undefined && status >= 400) return status >= 500;
	return result.data === undefined;
}

/**
 * {@link isTemporaryFailure} for calls from the browser. There a 401 is temporary too:
 * a call can go out before the page has its access token, or while the refresh of the
 * token fails for a moment, and the client then returns that 401 as it is.
 */
export function isTemporaryFailureInBrowser(result: ApiDataResult): boolean {
	return result.response?.status === 401 || isTemporaryFailure(result);
}
