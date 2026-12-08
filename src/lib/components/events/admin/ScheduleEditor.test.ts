import { render, screen, waitFor } from '@testing-library/svelte';
import { describe, it, expect, beforeAll } from 'vitest';
import userEvent from '@testing-library/user-event';
import ScheduleEditor from './ScheduleEditor.svelte';
import ScheduleEditorHarness from './ScheduleEditorHarness.test.svelte';
import { rowsToSessions, sessionsToRows, type ScheduleRow } from './schedule-rows';

const ANCHOR = '2030-01-01T10:00';

beforeAll(() => {
	const noop = (): void => {
		// no-op: jsdom has no layout and no pointer capture
	};
	if (typeof Element.prototype.hasPointerCapture !== 'function') {
		Element.prototype.hasPointerCapture = (): boolean => false;
		Element.prototype.setPointerCapture = noop;
		Element.prototype.releasePointerCapture = noop;
	}
	if (typeof Element.prototype.scrollIntoView !== 'function') {
		Element.prototype.scrollIntoView = noop;
	}
});

// jsdom never lays the select popover out, so floating-ui leaves it visibility:hidden.
async function pickUnit(user: ReturnType<typeof userEvent.setup>, option: string): Promise<void> {
	await user.click(screen.getByLabelText('Duration unit'));
	const content = await waitFor(() => {
		const el = document.querySelector('[data-select-content]');
		if (!el) throw new Error('the select popover never opened');
		return el;
	});
	if (content.parentElement instanceof HTMLElement)
		content.parentElement.style.visibility = 'visible';
	await user.click(await screen.findByRole('option', { name: option }));
}

const storedMinutes = (): string | null => screen.getByTestId('duration-minutes').textContent;

describe('ScheduleEditor', () => {
	it('moves focus to the title of the new session after "Add session" (#1401)', async () => {
		const user = userEvent.setup();
		render(ScheduleEditor, { props: { rows: [], eventStart: ANCHOR } });

		await user.tab();
		expect(screen.getByRole('button', { name: /add session/i })).toHaveFocus();
		await user.keyboard(' ');

		const titles = screen.getAllByLabelText(/session title/i);
		expect(titles).toHaveLength(1);
		expect(titles[0]).toHaveFocus();
	});

	// Characterization for #1403: a duration entered in hours is stored in minutes.
	it('stores a session entered as "3 Hours" as 180 minutes (#1403)', async () => {
		const user = userEvent.setup();
		render(ScheduleEditorHarness);

		await user.click(screen.getByRole('button', { name: /add session/i }));
		await user.type(screen.getByLabelText('Duration'), '3');
		await pickUnit(user, 'Hours');

		expect(storedMinutes()).toBe('[180]');
		expect(screen.getByLabelText('Duration unit')).toHaveTextContent('Hours');
	});

	it('shows a saved 180-minute session as "3 Hours" again after the round trip (#1403)', () => {
		const row: ScheduleRow = {
			id: 1,
			title: 'Workshop',
			startLocal: ANCHOR,
			durationMinutes: 180,
			location: '',
			description: '',
			isRequired: false
		};
		const sessions = rowsToSessions([row], ANCHOR);
		expect(sessions[0].duration_minutes).toBe(180);

		render(ScheduleEditorHarness, { props: { initialRows: sessionsToRows(sessions, ANCHOR) } });

		expect((screen.getByLabelText('Duration') as HTMLInputElement).value).toBe('3');
		expect(screen.getByLabelText('Duration unit')).toHaveTextContent('Hours');
		expect(storedMinutes()).toBe('[180]');
	});
});
