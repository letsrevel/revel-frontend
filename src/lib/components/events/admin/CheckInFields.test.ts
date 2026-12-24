import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import CheckInFields from './CheckInFields.svelte';
import type { EventCreateSchema } from '$lib/api/generated/types.gen';
import { formatDateTime } from '$lib/utils/date';

type FormData = Partial<EventCreateSchema>;
const START = '2026-08-01T18:00';

/** Renders the fields with a parent that merges updates, as the editor and the wizard do. */
function setup(initial: FormData = {}, validationErrors: Record<string, string> = {}) {
	let formData: FormData = { start: START, check_in_starts_at: null, ...initial };
	const onUpdate = vi.fn((patch: FormData) => {
		formData = { ...formData, ...patch };
		void view.rerender({ formData, onUpdate, validationErrors });
	});
	const view = render(CheckInFields, { props: { formData, onUpdate, validationErrors } });
	return {
		onUpdate,
		data: () => formData,
		update: (patch: FormData) => onUpdate(patch)
	};
}

const select = () => screen.getByRole<HTMLSelectElement>('combobox', { name: 'Check-in opens' });
const exactField = () => screen.queryByLabelText<HTMLInputElement>('Exact opening time');
const opens = (local: string) => `Check-in opens: ${formatDateTime(new Date(local))}`;

describe('CheckInFields', () => {
	it('shows the default lead and the resolved time, without the exact field', () => {
		const { onUpdate } = setup();
		expect(select()).toHaveDisplayValue('1 hour before event start (default)');
		expect(screen.getByText(opens('2026-08-01T17:00'))).toHaveAttribute('aria-live', 'polite');
		expect(exactField()).toBeNull();
		expect(onUpdate).not.toHaveBeenCalled();
	});

	it('shows a stored value outside the list as itself', () => {
		setup({ check_in_lead_minutes: 45 });
		expect(select()).toHaveDisplayValue('45 minutes before event start');
		expect(screen.getByText(opens('2026-08-01T17:15'))).toBeInTheDocument();
	});

	it('a lead clears the exact time', async () => {
		const { onUpdate } = setup({ check_in_starts_at: '2026-08-01T10:00' });
		expect(select()).toHaveDisplayValue('At an exact time');
		await userEvent.selectOptions(select(), '2 hours before event start');
		expect(onUpdate).toHaveBeenLastCalledWith({
			check_in_lead_minutes: 120,
			check_in_starts_at: null
		});
		expect(exactField()).toBeNull();
		expect(screen.getByText(opens('2026-08-01T16:00'))).toBeInTheDocument();
	});

	it('a lead chosen right after "At an exact time" hides the exact field again', async () => {
		setup();
		await userEvent.selectOptions(select(), 'At an exact time');
		await userEvent.selectOptions(select(), '2 hours before event start');
		expect(select()).toHaveDisplayValue('2 hours before event start');
		expect(exactField()).toBeNull();
	});

	it('at the event start sends 0, not the default', async () => {
		const { onUpdate } = setup();
		await userEvent.selectOptions(select(), 'At event start');
		expect(onUpdate).toHaveBeenLastCalledWith({
			check_in_lead_minutes: 0,
			check_in_starts_at: null
		});
		expect(select()).toHaveDisplayValue('At event start');
		expect(screen.getByText(opens(START))).toBeInTheDocument();
	});

	it('an exact time starts from the time that applies now and keeps the lead', async () => {
		const { data } = setup({ check_in_lead_minutes: 45 });
		await userEvent.selectOptions(select(), 'At an exact time');
		expect(exactField()).toHaveValue('2026-08-01T17:15');
		expect(data()).toMatchObject({
			check_in_starts_at: '2026-08-01T17:15',
			check_in_lead_minutes: 45
		});
	});

	it('exact, lead, exact again prefills from the lead, not from the old exact time', async () => {
		setup({ check_in_starts_at: '2026-08-01T10:00' });
		await userEvent.selectOptions(select(), '3 hours before event start');
		await userEvent.selectOptions(select(), 'At an exact time');
		expect(exactField()).toHaveValue('2026-08-01T15:00');
	});

	it('a cleared exact time keeps its field and shows the lead time that applies', async () => {
		const { data } = setup({ check_in_starts_at: '2026-08-01T10:00', check_in_lead_minutes: 30 });
		await userEvent.clear(screen.getByLabelText('Exact opening time'));
		expect(data().check_in_starts_at).toBeNull();
		expect(exactField()).toBeInTheDocument();
		expect(select()).toHaveDisplayValue('At an exact time');
		expect(screen.getByText(opens('2026-08-01T17:30'))).toBeInTheDocument();
	});

	it('offers the exact field without a start, and no resolved time', async () => {
		const { data } = setup({ start: '' });
		expect(screen.queryByText(/Check-in opens:/)).toBeNull();
		await userEvent.selectOptions(select(), 'At an exact time');
		expect(exactField()).toHaveValue('');
		expect(data().check_in_starts_at).toBeNull();
	});

	it('follows a new start time', async () => {
		const { update } = setup();
		update({ start: '2026-08-02T20:00' });
		expect(await screen.findByText(opens('2026-08-02T19:00'))).toBeInTheDocument();
	});

	it('shows each backend error at its field', () => {
		setup({}, { check_in_lead_minutes: 'Opens too late.', check_in_ends_at: 'Ends too early.' });
		expect(select()).toBeInvalid();
		expect(select()).toHaveAccessibleDescription(/Opens too late\./);
		const ends = screen.getByLabelText('Check-in Closes At');
		expect(ends).toBeInvalid();
		expect(ends).toHaveAccessibleDescription('Ends too early.');
	});
});
