import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi } from 'vitest';
import CheckInWindowDialog from './CheckInWindowDialog.svelte';
import { CheckInWindowError } from '$lib/components/tickets/check-in-window';

const error = (code: 'check_in_not_open' | 'check_in_closed') =>
	new CheckInWindowError({
		detail: 'x',
		code,
		opens_at: '2026-12-20T18:00:00Z',
		closes_at: '2026-12-21T02:00:00Z'
	});

function setup(
	code: 'check_in_not_open' | 'check_in_closed' = 'check_in_not_open',
	pending = false
) {
	const onConfirm = vi.fn();
	const onCancel = vi.fn();
	render(CheckInWindowDialog, {
		props: { open: true, error: error(code), pending, onConfirm, onCancel }
	});
	return { onConfirm, onCancel };
}

describe('CheckInWindowDialog', () => {
	it('names the refusal for each code and states that nothing was checked in', () => {
		setup('check_in_not_open');
		expect(screen.getByText('Check-in is not open yet')).toBeInTheDocument();
		expect(screen.getByText(/nothing has been checked in yet/i)).toBeInTheDocument();
		expect(screen.getByRole('alert')).toHaveTextContent(/Check-in opens .* and closes /);
	});

	it('uses the closed title for check_in_closed', () => {
		setup('check_in_closed');
		expect(screen.getByText('Check-in has closed')).toBeInTheDocument();
	});

	it('focuses Cancel first', async () => {
		setup();
		const cancel = await screen.findByRole('button', { name: 'Cancel' });
		await vi.waitFor(() => expect(cancel).toHaveFocus());
	});

	it('calls the callbacks', async () => {
		const { onConfirm, onCancel } = setup();
		await userEvent.click(screen.getByRole('button', { name: 'Check in anyway' }));
		expect(onConfirm).toHaveBeenCalledTimes(1);
		await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
		expect(onCancel).toHaveBeenCalledTimes(1);
	});

	it('cancels on Escape when idle', async () => {
		const { onCancel } = setup();
		await userEvent.keyboard('{Escape}');
		expect(onCancel).toHaveBeenCalledTimes(1);
	});

	it('blocks every dismissal route while pending', async () => {
		const { onCancel } = setup('check_in_not_open', true);
		expect(screen.queryByRole('button', { name: 'Close' })).not.toBeInTheDocument();
		await userEvent.keyboard('{Escape}');
		expect(onCancel).not.toHaveBeenCalled();
		expect(screen.getByRole('alert')).toBeInTheDocument();
	});
});
