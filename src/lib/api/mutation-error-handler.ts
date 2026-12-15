import { toast } from 'svelte-sonner';
import * as m from '$lib/paraglide/messages.js';
import { extractErrorMessage, isAuthError } from '$lib/utils/errors';
import { isImpersonatedSessionError } from '$lib/utils/impersonation';
import { isTenantSessionError, tenantSessionMessage } from '$lib/utils/tenant-session';

/**
 * Global TanStack Query `onError` for mutations. Individual mutations can
 * override it with their own `onError`.
 *
 * @param getPlatformOrigin - Reads the main-site origin at error time (the
 *   root layout passes `data.customDomains?.platformOrigin`).
 */
export function createMutationOnError(
	getPlatformOrigin: () => string | null | undefined
): (error: unknown) => void {
	return (error: unknown) => {
		// An impersonated session refused by a guarded route is a 403, but the
		// auth interceptor does not handle it: tell the user why.
		if (isImpersonatedSessionError(error)) {
			toast.error(m['rootLayout.actionFailed'](), {
				description: m['impersonation.actionUnavailable']()
			});
			return;
		}

		// A guarded route refused a session that started on a custom domain.
		// Name the main site when the platform origin is known.
		if (isTenantSessionError(error)) {
			toast.error(m['rootLayout.actionFailed'](), {
				description: tenantSessionMessage(getPlatformOrigin())
			});
			return;
		}

		// Skip auth errors (401/403) - these are handled by the auth interceptor
		if (isAuthError(error)) {
			return;
		}

		// Mutations that have already toasted a user-friendly inline
		// message can mark their error with `silent: true` to opt out
		// of this global "Action failed" toast and avoid a duplicate.
		if (error && typeof error === 'object' && (error as { silent?: boolean }).silent === true) {
			return;
		}

		// Extract user-friendly error message
		const message = extractErrorMessage(error);

		// Show toast notification to user
		toast.error(m['rootLayout.actionFailed'](), {
			description: message
		});
	};
}
