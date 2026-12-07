import { render, screen, within } from '@testing-library/svelte';
import { userEvent } from '@testing-library/user-event';
import { describe, it, expect, vi } from 'vitest';
import * as m from '$lib/paraglide/messages.js';
import Page from './+page.svelte';

vi.mock('$app/forms', () => ({ enhance: () => ({ destroy: vi.fn() }) }));

const ORG = { id: 'org-1', slug: 'acme', name: 'Acme' };

function transfer(over: Record<string, unknown> = {}) {
	return {
		id: 't-1',
		organization: ORG,
		status: 'offered',
		recipient_email: 'new@example.com',
		previous_owner_role: 'stay_staff',
		disconnect_integrations: false,
		created_at: '2026-12-01T10:00:00Z',
		offered_at: '2026-12-02T10:00:00Z',
		expires_at: '2026-12-09T10:00:00Z',
		completes_at: null,
		...over
	};
}

function setup(
	data: { transfer?: unknown; loadError?: string | null; totpActive?: boolean },
	form: unknown = null
) {
	return render(Page, {
		props: {
			data: {
				organization: ORG,
				transfer: null,
				loadError: null,
				totpActive: false,
				...data
			},
			form
		} as never
	});
}

describe('ownership transfer page: start form', () => {
	it('renders the form, the legal text and no status card when there is no transfer', () => {
		setup({});
		expect(screen.getByRole('heading', { level: 1, name: 'Transfer ownership' })).toBeTruthy();
		expect(screen.getByLabelText(m['ownershipTransfer.owner.form.recipientEmail']())).toBeTruthy();
		expect(
			screen.getByLabelText(m['ownershipTransfer.owner.form.recipientEmailConfirm']())
		).toBeTruthy();
		const password = screen.getByLabelText(
			m['ownershipTransfer.owner.form.password']()
		) as HTMLInputElement;
		expect(password.type).toBe('password');
		expect(password.getAttribute('autocomplete')).toBe('current-password');
		expect(screen.getAllByText(m['ownershipTransfer.legal.ownerStripe']()).length).toBeGreaterThan(
			0
		);
		expect(screen.getByRole('button', { name: 'Start the transfer' })).toBeTruthy();
		expect(screen.queryByTestId('transfer-status-card')).toBeNull();
	});

	it('defaults the role to staying as staff and posts it', () => {
		const { container } = setup({});
		const hidden = container.querySelector('input[name="previous_owner_role"]') as HTMLInputElement;
		expect(hidden.value).toBe('stay_staff');
	});

	it('shows the 2FA field only when 2FA is on', () => {
		const first = setup({ totpActive: false });
		expect(screen.queryByLabelText(m['ownershipTransfer.owner.form.otp']())).toBeNull();
		first.unmount();
		setup({ totpActive: true });
		const otp = screen.getByLabelText(m['ownershipTransfer.owner.form.otp']()) as HTMLInputElement;
		expect(otp.getAttribute('inputmode')).toBe('numeric');
		expect(otp.getAttribute('autocomplete')).toBe('one-time-code');
		expect(otp.name).toBe('otp');
	});

	it('shows the 2FA field and its error after an otp refusal even when 2FA state is unknown', () => {
		setup(
			{ totpActive: false },
			{ action: 'start', field: 'otp', error: 'The two-factor code is not correct.' }
		);
		const otp = screen.getByLabelText(m['ownershipTransfer.owner.form.otp']());
		expect(otp).toBeTruthy();
		expect(otp.getAttribute('aria-invalid')).toBe('true');
		expect(screen.getByRole('alert').textContent).toContain('The two-factor code is not correct.');
	});

	it('posts acknowledge only after the box is ticked', async () => {
		const { container } = setup({});
		const form = container.querySelector('form') as HTMLFormElement;
		const box = screen.getByRole('checkbox') as HTMLInputElement;
		// A native (square) checkbox: only a ticked box is part of the form data.
		expect(box.type).toBe('checkbox');
		expect(new FormData(form).get('acknowledge')).toBeNull();
		await userEvent.click(box);
		expect(new FormData(form).get('acknowledge')).toBe('true');
	});

	it('shows a field error under its input, tied with aria-describedby, and keeps typed values', () => {
		setup(
			{},
			{
				action: 'start',
				error: 'The password is not correct.',
				field: 'password',
				values: {
					recipient_email: 'new@example.com',
					recipient_email_confirm: 'new@example.com',
					previous_owner_role: 'leave'
				}
			}
		);
		const password = screen.getByLabelText(m['ownershipTransfer.owner.form.password']());
		expect(password.getAttribute('aria-invalid')).toBe('true');
		const errorId = password.getAttribute('aria-describedby')?.split(' ').pop() as string;
		expect(document.getElementById(errorId)?.textContent).toContain('The password is not correct.');
		expect(
			(
				screen.getByLabelText(
					m['ownershipTransfer.owner.form.recipientEmail']()
				) as HTMLInputElement
			).value
		).toBe('new@example.com');
		expect((password as HTMLInputElement).value).toBe('');
	});

	it('shows an error without a field in an alert', () => {
		setup({}, { action: 'start', error: 'A transfer of this organization is already open.' });
		expect(screen.getByTestId('transfer-form-error').textContent).toContain('already open');
	});
});

describe('ownership transfer page: status card', () => {
	it('replaces the form with the card when a transfer is open', () => {
		setup({ transfer: transfer() });
		const card = screen.getByTestId('transfer-status-card');
		expect(within(card).getByText('new@example.com')).toBeTruthy();
		expect(within(card).getByText('Offered')).toBeTruthy();
		expect(within(card).getByText(m['ownershipTransfer.legal.staysStaff']())).toBeTruthy();
		expect(screen.queryByRole('button', { name: 'Start the transfer' })).toBeNull();
	});

	it('shows the waiting text and no date for an accepted transfer without completes_at', () => {
		setup({ transfer: transfer({ status: 'accepted', completes_at: null }) });
		const card = screen.getByTestId('transfer-status-card');
		expect(within(card).getByText(m['ownershipTransfer.status.waiting']())).toBeTruthy();
		expect(within(card).getByText(m['ownershipTransfer.legal.waiting']())).toBeTruthy();
		expect(within(card).queryByText(/The transfer completes on/)).toBeNull();
		expect(card.textContent).not.toMatch(/2026/);
	});

	it('shows the completion date for an accepted transfer with completes_at', () => {
		setup({ transfer: transfer({ status: 'accepted', completes_at: '2026-12-12T10:00:00Z' }) });
		const card = screen.getByTestId('transfer-status-card');
		expect(within(card).getByText(/The transfer completes on .*Dec.* 12, 2026/)).toBeTruthy();
		expect(within(card).queryByText(m['ownershipTransfer.legal.waiting']())).toBeNull();
	});

	it('tells the owner to check the mailbox while confirmation is pending', () => {
		setup({
			transfer: transfer({ status: 'pending_confirmation', offered_at: null, expires_at: null })
		});
		expect(screen.getByText(m['ownershipTransfer.owner.status.stepPending']())).toBeTruthy();
	});

	it('shows the leave role', () => {
		setup({ transfer: transfer({ previous_owner_role: 'leave' }) });
		expect(screen.getByText(m['ownershipTransfer.legal.leaves']())).toBeTruthy();
	});

	it('asks before cancelling and cancels only after Confirm', async () => {
		const submit = vi
			.spyOn(HTMLFormElement.prototype, 'requestSubmit')
			.mockImplementation(() => undefined);
		setup({ transfer: transfer() });
		await userEvent.click(screen.getByRole('button', { name: 'Cancel the transfer' }));
		const dialog = await screen.findByTestId('confirm-dialog');
		expect(submit).not.toHaveBeenCalled();
		await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel the transfer' }));
		expect(submit).toHaveBeenCalledTimes(1);
		submit.mockRestore();
	});

	it('does not cancel when the dialog is dismissed', async () => {
		const submit = vi
			.spyOn(HTMLFormElement.prototype, 'requestSubmit')
			.mockImplementation(() => undefined);
		setup({ transfer: transfer() });
		await userEvent.click(screen.getByRole('button', { name: 'Cancel the transfer' }));
		await screen.findByTestId('confirm-dialog');
		await userEvent.keyboard('{Escape}');
		expect(submit).not.toHaveBeenCalled();
		submit.mockRestore();
	});

	it('shows a cancel failure in an alert', () => {
		setup(
			{ transfer: transfer() },
			{ action: 'cancel', error: 'Only the owner of the organization can do this.' }
		);
		expect(screen.getByTestId('transfer-cancel-error').textContent).toContain('Only the owner');
	});
});

describe('ownership transfer page: messages', () => {
	it('shows a load error and neither form nor card', () => {
		setup({ loadError: 'Something went wrong. Please try again.' });
		expect(screen.getByTestId('transfer-load-error').textContent).toContain('Something went wrong');
		expect(screen.queryByRole('button', { name: 'Start the transfer' })).toBeNull();
		expect(screen.queryByTestId('transfer-status-card')).toBeNull();
	});

	it('shows a started transfer as a focus target, not a live region', () => {
		setup(
			{ transfer: transfer({ status: 'pending_confirmation' }) },
			{ action: 'start', started: true }
		);
		const message = screen.getByTestId('transfer-status-message');
		// Focus moves here (start-success.test.ts): a live region would read it twice.
		expect(message.getAttribute('tabindex')).toBe('-1');
		expect(message.getAttribute('aria-live')).toBeNull();
		expect(message.closest('[aria-live]')).toBeNull();
		expect(message.textContent).toContain(m['ownershipTransfer.owner.started']());
	});

	it('shows a cancelled transfer', () => {
		setup({}, { action: 'cancel', cancelled: true });
		expect(screen.getByTestId('transfer-status-message').textContent).toContain(
			m['ownershipTransfer.owner.cancelled']()
		);
	});
});

describe('ownership transfer page: otp field persistence', () => {
	it('keeps the OTP field after a later response that has no field', async () => {
		const { rerender } = setup(
			{ totpActive: false },
			{ action: 'start', field: 'otp', error: 'The two-factor code is not correct.' }
		);
		expect(screen.getByLabelText(m['ownershipTransfer.owner.form.otp']())).toBeTruthy();
		await rerender({
			data: {
				organization: ORG,
				transfer: null,
				loadError: null,
				totpActive: false
			},
			form: { action: 'start', errors: { acknowledge: 'Tick the box.' } }
		} as never);
		expect(screen.getByLabelText(m['ownershipTransfer.owner.form.otp']())).toBeTruthy();
	});
});
