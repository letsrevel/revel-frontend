import { render, screen } from '@testing-library/svelte';
import { describe, it, expect, vi } from 'vitest';
import userEvent from '@testing-library/user-event';
import RefundPolicyEditor from './RefundPolicyEditor.svelte';

/**
 * Regression cover for #935: the unit shown in a bracket's picker must be the
 * unit the typed number is interpreted in. Clearing the amount used to round-trip
 * the value through the parent as `0`, which made DurationInput re-pick the unit
 * (hours) while the label still read Days.
 */
describe('RefundPolicyEditor', () => {
	const hoursInput = (): HTMLInputElement =>
		screen.getByLabelText('Time before event') as HTMLInputElement;
	const unitTrigger = (): HTMLElement => screen.getByLabelText('Time before event unit');
	const summary = (): string | undefined => screen.getByRole('list').textContent?.trim();

	it('seeds a fresh bracket as 3 days', async () => {
		const user = userEvent.setup();
		render(RefundPolicyEditor, { props: { value: null, onChange: vi.fn() } });

		await user.click(screen.getByRole('button', { name: 'Add another bracket' }));

		expect(hoursInput().value).toBe('3');
		expect(unitTrigger()).toHaveTextContent('Days');
		expect(summary()).toBe('≥ 3 days before → 100% refund');
	});

	it('interprets a retyped amount in the unit still shown in the picker (#935)', async () => {
		const user = userEvent.setup();
		const onChange = vi.fn();
		render(RefundPolicyEditor, { props: { value: null, onChange } });

		await user.click(screen.getByRole('button', { name: 'Add another bracket' }));
		await user.clear(hoursInput());

		// Clearing the amount must not rewrite the unit under the user.
		expect(unitTrigger()).toHaveTextContent('Days');

		await user.type(hoursInput(), '7');

		expect(unitTrigger()).toHaveTextContent('Days');
		expect(summary()).toBe('≥ 7 days before → 100% refund');
		expect(onChange.mock.calls.at(-1)?.[0]).toEqual({
			tiers: [{ minutes_before_event: 10080, refund_percentage: '100' }]
		});
	});

	it('restores the committed amount when the field is emptied and abandoned', async () => {
		const user = userEvent.setup();
		render(RefundPolicyEditor, { props: { value: null, onChange: vi.fn() } });

		await user.click(screen.getByRole('button', { name: 'Add another bracket' }));
		await user.clear(hoursInput());
		await user.tab();

		// A bracket has no "empty" state — this editor passes no emptyValue — so an
		// emptied field is half-typed, not a request to save a 0-hour bracket.
		expect(hoursInput().value).toBe('3');
		expect(unitTrigger()).toHaveTextContent('Days');
		expect(summary()).toBe('≥ 3 days before → 100% refund');
	});

	it('commits nothing on blur when the settled amount is already committed', async () => {
		const user = userEvent.setup();
		const onChange = vi.fn();
		render(RefundPolicyEditor, { props: { value: null, onChange } });

		await user.click(screen.getByRole('button', { name: 'Add another bracket' }));
		await user.clear(hoursInput());
		await user.type(hoursInput(), '3');

		// The edit landed back on the value already committed, so releasing the
		// buffer has nothing to write — writing it anyway marks the form dirty for
		// an edit that changed nothing.
		const before = onChange.mock.calls.length;
		await user.tab();

		expect(onChange.mock.calls.length).toBe(before);
	});

	it('keeps each bracket row with its own data when one is removed', async () => {
		const user = userEvent.setup();
		render(RefundPolicyEditor, {
			props: {
				value: {
					tiers: [
						{ minutes_before_event: 4320, refund_percentage: '100' },
						{ minutes_before_event: 1440, refund_percentage: '50' },
						{ minutes_before_event: 720, refund_percentage: '25' }
					]
				},
				onChange: vi.fn()
			}
		});

		const rowText = () =>
			(screen.getAllByLabelText('Time before event') as HTMLInputElement[]).map(
				(input, i) =>
					`${input.value} ${screen.getAllByLabelText('Time before event unit')[i].textContent?.trim()}`
			);
		expect(rowText()).toEqual(['3 Days', '1 Days', '12 Hours']);

		await user.click(screen.getAllByRole('button', { name: 'Remove bracket' })[0]);

		expect(rowText()).toEqual(['1 Days', '12 Hours']);
	});

	it('renders an existing policy with the largest whole unit', () => {
		render(RefundPolicyEditor, {
			props: {
				value: { tiers: [{ minutes_before_event: 10080, refund_percentage: '50' }] },
				onChange: vi.fn()
			}
		});

		expect(hoursInput().value).toBe('1');
		expect(unitTrigger()).toHaveTextContent('Weeks');
	});

	const flatFeeInput = (): HTMLInputElement =>
		screen.getByLabelText('Processing fee (deducted from every refund)') as HTMLInputElement;

	it('seeds a legacy hours-only bracket as minutes and emits minutes only', async () => {
		const user = userEvent.setup();
		const onChange = vi.fn();
		render(RefundPolicyEditor, {
			props: { value: { tiers: [{ hours_before_event: 24, refund_percentage: '100' }] }, onChange }
		});

		await user.type(flatFeeInput(), '2');

		// Fails if the draft is seeded from hours_before_event alone (would emit 24) or
		// if emit() still writes hours_before_event.
		expect(onChange.mock.calls.at(-1)?.[0]).toEqual({
			tiers: [{ minutes_before_event: 1440, refund_percentage: '100' }],
			flat_fee: '2'
		});
	});

	it('round-trips a 90-minute bracket without an hours key', async () => {
		const user = userEvent.setup();
		const onChange = vi.fn();
		render(RefundPolicyEditor, {
			props: {
				value: { tiers: [{ minutes_before_event: 90, refund_percentage: '100' }] },
				onChange
			}
		});

		await user.type(flatFeeInput(), '1');

		const policy = onChange.mock.calls.at(-1)?.[0];
		// Fails if minutes are rounded to hours or hours_before_event is still sent.
		expect(policy.tiers).toEqual([{ minutes_before_event: 90, refund_percentage: '100' }]);
		expect(policy.tiers[0]).not.toHaveProperty('hours_before_event');
	});

	it('flags two brackets in the same hour and links the message to the field', () => {
		const onValidityChange = vi.fn();
		render(RefundPolicyEditor, {
			props: {
				value: {
					tiers: [
						{ minutes_before_event: 100, refund_percentage: '100' },
						{ minutes_before_event: 90, refund_percentage: '50' }
					]
				},
				onChange: vi.fn(),
				onValidityChange
			}
		});

		const message = screen.getByText(/same hour before the event/);
		const second = screen.getAllByLabelText('Time before event')[1];
		// Fails without the same-hour rule: 90 < 100 passes the plain descending check.
		expect(onValidityChange.mock.calls.at(-1)?.[0]).toBe(false);
		expect(message.id).not.toBe('');
		expect(second.getAttribute('aria-describedby')).toContain(message.id);
		expect(second).toHaveAttribute('aria-invalid', 'true');
	});

	it('links a percentage error to the percentage field', () => {
		render(RefundPolicyEditor, {
			props: {
				value: {
					tiers: [
						{ minutes_before_event: 4320, refund_percentage: '50' },
						{ minutes_before_event: 1440, refund_percentage: '80' }
					]
				},
				onChange: vi.fn()
			}
		});

		const pct = document.getElementById('refund-pct-1') as HTMLInputElement;
		expect(pct).toHaveAttribute('aria-invalid', 'true');
		expect(document.getElementById('refund-pct-1-error')).toBeInTheDocument();
		expect(pct.getAttribute('aria-describedby')).toBe('refund-pct-1-error');
	});

	describe('add-bracket defaults', () => {
		const addButton = (): HTMLElement =>
			screen.getByRole('button', { name: 'Add another bracket' });
		const lastRow = (): string => {
			const inputs = screen.getAllByLabelText('Time before event') as HTMLInputElement[];
			const units = screen.getAllByLabelText('Time before event unit');
			const i = inputs.length - 1;
			return `${inputs[i].value} ${units[i].textContent?.trim()}`;
		};
		const seed = (minutes: number) =>
			render(RefundPolicyEditor, {
				props: {
					value: { tiers: [{ minutes_before_event: minutes, refund_percentage: '100' }] },
					onChange: vi.fn()
				}
			});

		it('halves whole days: 3 days -> 1 day', async () => {
			const user = userEvent.setup();
			seed(4320);
			await user.click(addButton());
			// Fails if the halving still works in hours-as-days units (would not give 1440).
			expect(lastRow()).toBe('1 Days');
		});

		it('halves 90 minutes to 45 minutes', async () => {
			const user = userEvent.setup();
			seed(90);
			await user.click(addButton());
			// Fails if the sub-2-hour branch is missing (it would pick an hour step or null).
			expect(lastRow()).toBe('45 Minutes');
		});

		it('halves 3 hours to 1 hour (whole hours, not days)', async () => {
			const user = userEvent.setup();
			seed(180);
			await user.click(addButton());
			// Fails if the >= 120 min branch is replaced by a plain minute halving (90 Minutes).
			expect(lastRow()).toBe('1 Hours');
		});

		it('disables the add button once 45 minutes is the last bracket', () => {
			seed(45);
			// Fails if the < 60 min branch returns a default instead of null.
			expect(addButton()).toBeDisabled();
		});
	});
});
