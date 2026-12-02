import { render, screen, waitFor } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { toast } from 'svelte-sonner';
import Page from './+page.svelte';

const submitted: string[] = [];
// When set, a submit runs the form's enhance callback and feeds it this result.
let enhanceResult: { type: string; data?: unknown } | null = null;
vi.mock('$app/forms', () => ({
	enhance: (node: HTMLFormElement, submit?: (input: { cancel: () => void }) => unknown) => {
		const onSubmit = async (e: Event) => {
			e.preventDefault();
			submitted.push(node.getAttribute('action') ?? '');
			if (!enhanceResult || !submit) return;
			const after = submit({ cancel: vi.fn() });
			if (typeof after === 'function') await after({ result: enhanceResult });
		};
		node.addEventListener('submit', onSubmit);
		return { destroy: () => node.removeEventListener('submit', onSubmit) };
	},
	applyAction: vi.fn()
}));
vi.mock('$app/navigation', () => ({ invalidate: vi.fn() }));
vi.mock('svelte-sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock('$lib/stores/auth.svelte', () => ({ authStore: { accessToken: null } }));

const user = { id: 'u1', email: 'a@example.com', email_verified: true };
const data = { totpActive: false, user } as never;
const uri = 'otpauth://totp/Revel:a@example.com?secret=ABCDEFGHIJKLMNOP&issuer=Revel';

const lockedForm = {
	errors: { code: 'Two-factor verification is paused for your security. Try again in 5 minutes.' },
	totpLocked: true,
	retryAfterSeconds: 300
};

const passwordLockedForm = {
	errors: { password: 'Password entry is paused for your security. Try again in 5 minutes.' },
	passwordLocked: true,
	retryAfterSeconds: 300
};

function digitInputs(): HTMLInputElement[] {
	return Array.from({ length: 6 }, (_, i) => document.getElementById(`otp-input-${i}`)).filter(
		(el): el is HTMLInputElement => el instanceof HTMLInputElement
	);
}

afterEach(() => {
	submitted.length = 0;
	enhanceResult = null;
	vi.mocked(toast.error).mockClear();
	vi.useRealTimers();
});

describe('security page: enable flow keeps its setup UI after a failed verify', () => {
	it('shows the input, error and Cancel after a wrong code', async () => {
		const { rerender } = render(Page, { data, form: { success: true, provisioningUri: uri } });
		await screen.findByRole('button', { name: /cancel/i });
		await rerender({ data, form: { errors: { code: 'Invalid code' } } });
		expect(digitInputs()).toHaveLength(6);
		expect(screen.getByText('Invalid code')).toBeInTheDocument();
		expect(screen.getByRole('button', { name: /cancel/i })).toBeInTheDocument();
		expect(screen.queryByText(/loading setup data/i)).toBeNull();
		expect(screen.getByText('ABCDEFGHIJKLMNOP')).toBeInTheDocument();
	});

	it('shows the paused state with disabled inputs after totp_locked, and moves focus to the message', async () => {
		const { rerender } = render(Page, { data, form: { success: true, provisioningUri: uri } });
		await screen.findByRole('button', { name: /cancel/i });
		await rerender({ data, form: lockedForm });
		const message = await screen.findByText(/verification is paused/i);
		expect(message).toHaveAttribute('role', 'status');
		expect(message).toHaveAttribute('tabindex', '-1');
		expect(digitInputs().every((i) => i.disabled)).toBe(true);
		expect(screen.getByRole('button', { name: /cancel/i })).toBeInTheDocument();
		await waitFor(() => expect(document.activeElement).toBe(message));
	});

	it('links a wrong-code error to the digit inputs and marks them invalid', async () => {
		const { rerender } = render(Page, { data, form: { success: true, provisioningUri: uri } });
		await screen.findByRole('button', { name: /cancel/i });
		await rerender({ data, form: { errors: { code: 'Invalid code' } } });
		expect(digitInputs()).toHaveLength(6);
		for (const input of digitInputs()) {
			expect(input).toHaveAttribute('aria-invalid', 'true');
			expect(input).toHaveAccessibleDescription('Invalid code');
		}
	});

	it('a plain error keeps role=alert', async () => {
		const { rerender } = render(Page, { data, form: { success: true, provisioningUri: uri } });
		await screen.findByRole('button', { name: /cancel/i });
		await rerender({ data, form: { errors: { code: 'Invalid code' } } });
		expect(screen.getByText('Invalid code')).toHaveAttribute('role', 'alert');
	});
});

describe('security page: lock recovery', () => {
	it('re-enables the inputs once Retry-After elapses', async () => {
		vi.useFakeTimers({ shouldAdvanceTime: true });
		const { rerender } = render(Page, { data, form: { success: true, provisioningUri: uri } });
		await screen.findByRole('button', { name: /cancel/i });
		await rerender({ data, form: lockedForm });
		await waitFor(() => expect(digitInputs().every((i) => i.disabled)).toBe(true));
		vi.advanceTimersByTime(299_000);
		expect(digitInputs().every((i) => i.disabled)).toBe(true);
		vi.advanceTimersByTime(2_000);
		await waitFor(() => expect(digitInputs().every((i) => !i.disabled)).toBe(true));
		// The "try again in N minutes" text is stale once the lock has run out.
		expect(document.getElementById('totp-code-error')).toBeNull();
	});

	it('clears the lock on cancel and reopen of the disable flow', async () => {
		const ev = userEvent.setup();
		const { rerender } = render(Page, {
			data: { totpActive: true, user } as never,
			form: null
		});
		await ev.click(screen.getByRole('button', { name: /disable/i }));
		await rerender({ data: { totpActive: true, user } as never, form: lockedForm });
		await waitFor(() => expect(digitInputs().every((i) => i.disabled)).toBe(true));
		await ev.click(screen.getByRole('button', { name: /cancel/i }));
		await ev.click(screen.getByRole('button', { name: /disable/i }));
		expect(digitInputs().every((i) => !i.disabled)).toBe(true);
		// The dismissed lock's "try again in N minutes" text must not linger.
		expect(document.getElementById('totp-code-error')).toBeNull();
	});

	it('does not leave a timer behind when destroyed', async () => {
		vi.useFakeTimers({ shouldAdvanceTime: true });
		const { rerender, unmount } = render(Page, {
			data,
			form: { success: true, provisioningUri: uri }
		});
		await screen.findByRole('button', { name: /cancel/i });
		await rerender({ data, form: lockedForm });
		await waitFor(() => expect(vi.getTimerCount()).toBeGreaterThan(0));
		const before = vi.getTimerCount();
		unmount();
		expect(vi.getTimerCount()).toBeLessThan(before);
	});
});

describe('security page: password field', () => {
	it('asks for the account password in the enable form, linked to its error', async () => {
		const { rerender } = render(Page, { data, form: { success: true, provisioningUri: uri } });
		await screen.findByRole('button', { name: /cancel/i });
		const input = screen.getByLabelText(/account password/i);
		expect(input).toHaveAttribute('type', 'password');
		expect(input).toHaveAttribute('autocomplete', 'current-password');
		expect(input).toBeRequired();
		await rerender({ data, form: { errors: { password: 'Wrong password' } } });
		const err = screen.getByText('Wrong password');
		expect(err).toHaveAttribute('role', 'alert');
		expect(screen.getByLabelText(/account password/i)).toHaveAttribute('aria-describedby', err.id);
	});

	it('asks for the account password in the disable form', async () => {
		const ev = userEvent.setup();
		render(Page, { data: { totpActive: true, user } as never, form: null });
		await ev.click(screen.getByRole('button', { name: /disable/i }));
		expect(screen.getByLabelText(/account password/i)).toBeRequired();
	});

	it('disables the password field and submit after password_locked', async () => {
		const ev = userEvent.setup();
		const { rerender } = render(Page, { data, form: { success: true, provisioningUri: uri } });
		await screen.findByRole('button', { name: /cancel/i });
		await ev.type(screen.getByLabelText(/account password/i), 'hunter2');
		await ev.click(digitInputs()[0]);
		await ev.paste('123456');
		await waitFor(() => expect(screen.getByRole('button', { name: /verify/i })).toBeEnabled());
		await rerender({ data, form: passwordLockedForm });
		await waitFor(() => expect(screen.getByLabelText(/account password/i)).toBeDisabled());
		expect(screen.getByRole('button', { name: /verify/i })).toBeDisabled();
	});

	it('keeps the code lock message when an email-change result replaces the form', async () => {
		const { rerender } = render(Page, { data, form: { success: true, provisioningUri: uri } });
		await screen.findByRole('button', { name: /cancel/i });
		await rerender({ data, form: lockedForm });
		await screen.findByText(/verification is paused/i);
		await rerender({ data, form: { emailChange: { failed: true } } as never });
		const message = screen.getByText(/verification is paused/i);
		expect(message).toHaveAttribute('role', 'status');
		expect(digitInputs().every((i) => i.disabled)).toBe(true);
		for (const input of digitInputs())
			expect(input).toHaveAccessibleDescription(message.textContent ?? '');
	});

	it('keeps the password lock message when an email-change result replaces the form', async () => {
		const { rerender } = render(Page, { data, form: { success: true, provisioningUri: uri } });
		await screen.findByRole('button', { name: /cancel/i });
		await rerender({ data, form: passwordLockedForm });
		await screen.findByText(/password entry is paused/i);
		await rerender({ data, form: { emailChange: { failed: true } } as never });
		const message = screen.getByText(/password entry is paused/i);
		expect(message).toHaveAttribute('role', 'status');
		const input = screen.getByLabelText(/account password/i);
		expect(input).toBeDisabled();
		expect(input).toHaveAttribute('aria-describedby', message.id);
	});

	it('shows the impersonation message as an alert', async () => {
		render(Page, {
			data,
			form: { errors: { form: 'This action is not available while you are impersonating a user.' } }
		});
		expect(screen.getByRole('alert')).toHaveTextContent(/impersonating/i);
	});

	it('does not show the email-change password error in the 2FA card', async () => {
		const ev = userEvent.setup();
		const { rerender } = render(Page, {
			data: { totpActive: true, user } as never,
			form: null
		});
		await ev.click(screen.getByRole('button', { name: /disable/i }));
		expect(screen.getByLabelText(/account password/i)).toBeInTheDocument();
		const twoFactorCard = screen
			.getByLabelText(/account password/i)
			.closest('.rounded-lg.border') as Element;
		await rerender({
			data: { totpActive: true, user } as never,
			form: { errors: { password: 'wrongPassword' }, emailChange: { failed: true } } as never
		});
		expect(twoFactorCard.textContent).not.toContain('wrongPassword');
		expect(screen.getByLabelText(/account password/i)).not.toHaveAttribute('aria-invalid', 'true');
	});
});

describe('security page: setup is not repeated', () => {
	it('calls setup once; no setup button while the QR shows, even after a failed verify', async () => {
		const ev = userEvent.setup();
		const { rerender } = render(Page, { data, form: null });
		await ev.click(screen.getByRole('button', { name: /^enable/i }));
		expect(submitted.filter((a) => a === '?/setup')).toHaveLength(1);
		await rerender({ data, form: { success: true, provisioningUri: uri } });
		await screen.findByRole('button', { name: /cancel/i });
		await rerender({ data, form: { errors: { code: 'Invalid code' } } });
		expect(screen.queryByRole('button', { name: /^enable/i })).toBeNull();
		expect(document.querySelector('form[action="?/setup"]')).toBeNull();
		expect(submitted.filter((a) => a === '?/setup')).toHaveLength(1);
	});

	it('shows a toast when the setup request itself errors', async () => {
		const ev = userEvent.setup();
		enhanceResult = { type: 'error' };
		render(Page, { data, form: null });
		await ev.click(screen.getByRole('button', { name: /^enable/i }));
		await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(1));
	});
});
