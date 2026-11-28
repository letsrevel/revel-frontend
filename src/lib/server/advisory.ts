/**
 * Deadline for advisory (warning-only) server requests, such as the admin setting
 * warnings (#1314). On timeout the caller fails open: the page loads without the
 * warning.
 */
export const ADVISORY_REQUEST_TIMEOUT_MS = 3000;
