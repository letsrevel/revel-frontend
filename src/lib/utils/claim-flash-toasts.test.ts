import { describe, it, expect, vi } from 'vitest';
import * as m from '$lib/paraglide/messages.js';
import { showClaimFlashToasts } from './claim-flash-toasts';

function setup() {
	const toast = { success: vi.fn(), warning: vi.fn() };
	const goto = vi.fn();
	return { toast, goto, deps: { toast, goto } };
}

describe('showClaimFlashToasts', () => {
	it('toasts a successful organization and event claim', () => {
		const { toast, deps } = setup();
		showClaimFlashToasts(
			[
				{ type: 'organization', success: true, name: 'Acme' },
				{ type: 'event', success: true, name: 'Party' }
			],
			deps
		);
		expect(toast.success).toHaveBeenCalledWith(
			m['common.claimSuccess_organization']({ name: 'Acme' })
		);
		expect(toast.success).toHaveBeenCalledWith(m['common.claimSuccess_event']({ name: 'Party' }));
		expect(toast.warning).not.toHaveBeenCalled();
	});

	it('warns with an action to the profile page when the organization asks for a complete profile', () => {
		const { toast, goto, deps } = setup();
		showClaimFlashToasts(
			[{ type: 'organization', success: false, reason: 'complete_profile' }],
			deps
		);
		expect(toast.warning).toHaveBeenCalledTimes(1);
		const [message, options] = toast.warning.mock.calls[0];
		expect(message).toBe(m['common.claimProfileRequired_organization']());
		expect(options.duration).toBe(15000);
		expect(options.action.label).toBe(m['membershipProfile.cta']());
		options.action.onClick();
		expect(goto).toHaveBeenCalledTimes(1);
		const href = goto.mock.calls[0][0] as string;
		expect(href).toContain('/account/profile');
		expect(href).toContain('gate=membership_profile');
		expect(href).not.toContain('redirect=');
		expect(toast.success).not.toHaveBeenCalled();
	});

	it('shows nothing for a generic failure', () => {
		const { toast, deps } = setup();
		showClaimFlashToasts([{ type: 'organization', success: false }], deps);
		expect(toast.success).not.toHaveBeenCalled();
		expect(toast.warning).not.toHaveBeenCalled();
	});
});
