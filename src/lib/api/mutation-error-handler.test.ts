import { describe, it, expect, vi, beforeEach } from 'vitest';
import { toast } from 'svelte-sonner';
import * as m from '$lib/paraglide/messages.js';
import { createMutationOnError } from './mutation-error-handler';

vi.mock('svelte-sonner', () => ({
	toast: { error: vi.fn() }
}));

describe('createMutationOnError', () => {
	beforeEach(() => {
		vi.clearAllMocks();
	});

	it('shows the tenant-session toast naming the platform host', () => {
		const onError = createMutationOnError(() => 'https://app.example.org');

		// status 403 makes this an auth error too: the branch must run before the skip.
		onError({ code: 'tenant_session', status: 403, detail: 'backend text' });

		expect(toast.error).toHaveBeenCalledTimes(1);
		const options = vi.mocked(toast.error).mock.calls[0][1] as { description: string };
		expect(options.description).toContain('app.example.org');
		expect(options.description).not.toContain('backend text');
	});

	it('shows the generic tenant-session copy when the platform origin is null', () => {
		const onError = createMutationOnError(() => null);

		onError({ code: 'tenant_session', status: 403, detail: 'backend text' });

		expect(toast.error).toHaveBeenCalledTimes(1);
		expect(toast.error).toHaveBeenCalledWith(m['rootLayout.actionFailed'](), {
			description: m['tenantSession.actionUnavailable']()
		});
	});

	it('shows the impersonation toast', () => {
		const onError = createMutationOnError(() => null);

		onError({ code: 'impersonated_session', status: 403 });

		expect(toast.error).toHaveBeenCalledTimes(1);
		expect(toast.error).toHaveBeenCalledWith(m['rootLayout.actionFailed'](), {
			description: m['impersonation.actionUnavailable']()
		});
	});

	it('skips plain auth errors without a toast', () => {
		const onError = createMutationOnError(() => null);

		onError({ status: 403, detail: 'x' });

		expect(toast.error).not.toHaveBeenCalled();
	});

	it('skips errors marked silent without a toast', () => {
		const onError = createMutationOnError(() => null);

		onError({ silent: true, detail: 'x' });

		expect(toast.error).not.toHaveBeenCalled();
	});

	it('shows the generic action-failed toast with a description', () => {
		const onError = createMutationOnError(() => null);

		onError({ detail: 'Something broke' });

		expect(toast.error).toHaveBeenCalledTimes(1);
		expect(toast.error).toHaveBeenCalledWith(
			m['rootLayout.actionFailed'](),
			expect.objectContaining({ description: expect.any(String) })
		);
	});
});
