import * as m from '$lib/paraglide/messages.js';

/**
 * Tenant-session utilities for detecting and handling sessions that started on
 * an organization's custom domain.
 *
 * When a session started on a custom domain tries an action that needs a
 * main-site session, the backend answers 403 with `code: "tenant_session"`.
 * Branch on the code only, never on the translated `detail`.
 */

/**
 * True when an API error body is the backend's "needs a main-site session"
 * answer (`code: "tenant_session"`).
 */
export function isTenantSessionError(error: unknown): boolean {
	return (
		typeof error === 'object' &&
		error !== null &&
		'code' in error &&
		(error as { code: unknown }).code === 'tenant_session'
	);
}

/**
 * Message for the tenant-session refusal. Names the main site host when the
 * platform origin is known; otherwise returns the generic copy.
 */
export function tenantSessionMessage(platformOrigin: string | null | undefined): string {
	if (!platformOrigin) {
		return m['tenantSession.actionUnavailable']();
	}
	try {
		const host = new URL(platformOrigin).host;
		if (!host) return m['tenantSession.actionUnavailable']();
		return m['tenantSession.actionUnavailableOn']({ site: host });
	} catch {
		return m['tenantSession.actionUnavailable']();
	}
}
