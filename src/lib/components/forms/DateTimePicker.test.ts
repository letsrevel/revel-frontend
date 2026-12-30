import { render, screen } from '@testing-library/svelte';
import { describe, it, expect, vi } from 'vitest';
import userEvent from '@testing-library/user-event';
import DateTimePicker from './DateTimePicker.svelte';
import { toDateTimeLocal } from '$lib/utils/datetime';

describe('DateTimePicker', () => {
	it('renders with label', () => {
		render(DateTimePicker, {
			props: {
				label: 'Event Start Time'
			}
		});

		expect(screen.getByLabelText('Event Start Time')).toBeInTheDocument();
	});

	it('shows required indicator when required', () => {
		render(DateTimePicker, {
			props: {
				label: 'Start Time',
				required: true
			}
		});

		const label = screen.getByText('Start Time').parentElement;
		expect(label?.textContent).toContain('*');
	});

	it('displays error message', () => {
		render(DateTimePicker, {
			props: {
				label: 'Start Time',
				error: 'Start time is required'
			}
		});

		expect(screen.getByRole('alert')).toHaveTextContent('Start time is required');
	});

	it('accepts initial value', () => {
		const initialValue = '2025-10-20T14:30:00';

		render(DateTimePicker, {
			props: {
				value: initialValue,
				label: 'Start Time'
			}
		});

		const input = screen.getByLabelText('Start Time') as HTMLInputElement;
		// Should be formatted to datetime-local format (without seconds)
		expect(input.value).toBe('2025-10-20T14:30');
	});

	it('calls onValueChange when value changes', async () => {
		const user = userEvent.setup();
		const handleChange = vi.fn();

		render(DateTimePicker, {
			props: {
				label: 'Start Time',
				onValueChange: handleChange
			}
		});

		const input = screen.getByLabelText('Start Time') as HTMLInputElement;
		await user.clear(input);
		await user.type(input, '2025-10-20T14:30');

		expect(handleChange).toHaveBeenCalled();
	});

	it('respects disabled state', () => {
		render(DateTimePicker, {
			props: {
				label: 'Start Time',
				disabled: true
			}
		});

		const input = screen.getByLabelText('Start Time') as HTMLInputElement;
		expect(input).toBeDisabled();
	});

	it('sets aria-invalid when error is present', () => {
		render(DateTimePicker, {
			props: {
				label: 'Start Time',
				error: 'Invalid date'
			}
		});

		const input = screen.getByLabelText('Start Time') as HTMLInputElement;
		expect(input).toHaveAttribute('aria-invalid', 'true');
	});

	it('supports min and max constraints', () => {
		const min = '2025-10-20T10:00:00';
		const max = '2025-10-20T18:00:00';

		render(DateTimePicker, {
			props: {
				label: 'Start Time',
				min,
				max
			}
		});

		const input = screen.getByLabelText('Start Time') as HTMLInputElement;
		expect(input.min).toBe('2025-10-20T10:00');
		expect(input.max).toBe('2025-10-20T18:00');
	});

	it('confirms the value and prevents form submission on Enter (#446)', () => {
		render(DateTimePicker, {
			props: {
				label: 'Start Time'
			}
		});

		const input = screen.getByLabelText('Start Time') as HTMLInputElement;
		input.focus();
		expect(document.activeElement).toBe(input);

		const event = new KeyboardEvent('keydown', {
			key: 'Enter',
			bubbles: true,
			cancelable: true
		});
		// dispatchEvent returns false when a handler called preventDefault on a cancelable event.
		const notPrevented = input.dispatchEvent(event);

		expect(notPrevented).toBe(false); // Enter was intercepted (no implicit form submit)
		expect(document.activeElement).not.toBe(input); // field was blurred (value committed)
	});

	it('is keyboard accessible', () => {
		render(DateTimePicker, {
			props: {
				label: 'Start Time'
			}
		});

		const input = screen.getByLabelText('Start Time');
		expect(input).toBeInstanceOf(HTMLInputElement);
		expect(input.getAttribute('type')).toBe('datetime-local');
	});

	it('shows an unambiguous textual readback of the selected value (#508)', () => {
		render(DateTimePicker, {
			props: { label: 'Start Time', value: '2025-10-20T14:30:00' }
		});
		const readback = screen.getByText(/20 Oct 2025/);
		expect(readback).toBeInTheDocument();
		expect(readback.textContent).not.toMatch(/\d{1,2}\/\d{1,2}/); // never numeric, in either order
	});

	it('renders no readback when no value is selected (#508)', () => {
		render(DateTimePicker, { props: { label: 'Start Time' } });
		expect(screen.queryByText(/Selected:/)).not.toBeInTheDocument();
	});

	it('updates the parent value when only a change event fires (iOS Safari wheel picker)', async () => {
		const handleChange = vi.fn();
		render(DateTimePicker, { props: { label: 'Start Time', onValueChange: handleChange } });

		const input = screen.getByLabelText('Start Time') as HTMLInputElement;
		input.value = '2030-05-01T10:15';
		input.dispatchEvent(new Event('change', { bubbles: true }));

		expect(handleChange).toHaveBeenCalledTimes(1);
		expect(handleChange.mock.calls[0][0]).toMatch(/^2030-05-01T10:15:00[+-]\d{2}:\d{2}$/);
		expect(input.value).toBe('2030-05-01T10:15');
	});

	it('notifies the parent once when input and change both fire (desktop)', () => {
		const handleChange = vi.fn();
		render(DateTimePicker, { props: { label: 'Start Time', onValueChange: handleChange } });

		const input = screen.getByLabelText('Start Time') as HTMLInputElement;
		input.value = '2030-05-01T10:15';
		input.dispatchEvent(new Event('input', { bubbles: true }));
		input.dispatchEvent(new Event('change', { bubbles: true }));

		expect(handleChange).toHaveBeenCalledTimes(1);
	});

	it('keeps a value that has seconds and milliseconds (iOS WebKit) and shows the readback (#1517)', async () => {
		const handleChange = vi.fn();
		render(DateTimePicker, { props: { label: 'Start Time', onValueChange: handleChange } });

		const input = screen.getByLabelText('Start Time') as HTMLInputElement;
		input.value = '2030-05-01T10:15:41.512';
		input.dispatchEvent(new Event('input', { bubbles: true }));

		expect(handleChange).toHaveBeenCalledTimes(1);
		expect(handleChange.mock.calls[0][0]).toMatch(/^2030-05-01T10:15:00[+-]\d{2}:\d{2}$/);
		expect(await screen.findByTestId('datetime-readback')).toBeInTheDocument();
		expect(input.value).not.toContain('NaN');
		expect(input.value).not.toBe('');
	});

	it('writes an outside change of the value into the input, but never echoes its own (#1517)', async () => {
		const { rerender } = render(DateTimePicker, {
			props: { label: 'Start Time', value: '2030-05-01T10:15:00+00:00' }
		});
		const input = screen.getByLabelText('Start Time') as HTMLInputElement;
		let writes = 0;
		const proto = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
		if (!proto?.set || !proto.get) throw new Error('no value descriptor');
		const protoGet = proto.get;
		const protoSet = proto.set;
		Object.defineProperty(input, 'value', {
			get: () => protoGet.call(input),
			set: (v: string) => {
				writes++;
				protoSet.call(input, v);
			},
			configurable: true
		});

		// The user picks a time: the component must not write into the input afterwards.
		protoSet.call(input, '2031-01-02T03:04');
		input.dispatchEvent(new Event('input', { bubbles: true }));
		await Promise.resolve();
		expect(writes).toBe(0);

		// The parent changes the value from outside: the input follows.
		await rerender({ value: '2032-06-07T08:09:00+00:00' });
		expect(writes).toBe(1);
		expect(input.value).toBe(toDateTimeLocal('2032-06-07T08:09:00+00:00'));
	});
	it('trims seconds from the input on change so minute-step validity holds (#1517)', () => {
		render(DateTimePicker, { props: { label: 'Start Time' } });
		const input = screen.getByLabelText('Start Time') as HTMLInputElement;
		input.value = '2030-05-01T10:15:41.512';
		input.dispatchEvent(new Event('change', { bubbles: true }));
		expect(input.value).toBe('2030-05-01T10:15');
	});

	it('emits an empty value when the user makes the entry partial (#1517)', () => {
		const handleChange = vi.fn();
		render(DateTimePicker, {
			props: {
				label: 'Start Time',
				value: '2030-05-01T10:15:00+00:00',
				onValueChange: handleChange
			}
		});
		const input = screen.getByLabelText('Start Time') as HTMLInputElement;
		input.value = '';
		Object.defineProperty(input, 'validity', { value: { badInput: true }, configurable: true });
		input.dispatchEvent(new Event('input', { bubbles: true }));
		expect(handleChange).toHaveBeenCalledWith('');
	});
});
