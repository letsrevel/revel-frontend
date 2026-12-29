import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi } from 'vitest';
import * as m from '$lib/paraglide/messages.js';
import Harness from './CheckboxListEditorHarness.test.svelte';
import { newCheckboxRow, type CheckboxRow } from './checkbox-draft';

vi.mock('$lib/components/forms/MarkdownEditor.svelte', async () => ({
	default: (await import('$lib/test-utils/MarkdownEditorStub.svelte')).default
}));

function setup(texts: string[] = [], props: Record<string, unknown> = {}) {
	const onRows = vi.fn<(rows: CheckboxRow[]) => void>();
	render(Harness, {
		props: { initial: texts.map((text) => newCheckboxRow(text)), onRows, ...props }
	});
	return { user: userEvent.setup(), onRows };
}

const button = (name: string) => screen.getByRole('button', { name });
const text = (n: number) => screen.getByRole('textbox', { name: `Text of checkbox ${n}` });
const values = () =>
	screen.queryAllByRole('textbox').map((el) => (el as HTMLTextAreaElement).value);

describe('CheckboxListEditor', () => {
	it('adds rows that are required, up to three', async () => {
		const { user, onRows } = setup();
		for (let i = 0; i < 4; i++) await user.click(button('Add checkbox'));

		expect(values()).toHaveLength(3);
		expect(onRows).toHaveBeenCalledTimes(3);
		for (const box of screen.getAllByRole('checkbox', { name: 'Required' })) {
			expect(box).toBeChecked();
			expect(box).toHaveAccessibleDescription(m['checkboxes.adminRequiredHint']());
		}
		expect(button('Add checkbox')).toHaveAttribute('aria-disabled', 'true');
		expect(button('Add checkbox')).toHaveAccessibleDescription('You can add up to 3 checkboxes.');
	});

	it('turns "required" off for one row', async () => {
		const { user, onRows } = setup(['a', 'b']);
		await user.click(screen.getAllByRole('checkbox', { name: 'Required' })[1]);
		expect(onRows.mock.lastCall?.[0].map((r) => r.required)).toEqual([true, false]);
	});

	it('moves a row with the keyboard and keeps the focus on its button', async () => {
		const { user } = setup(['a', 'b', 'c']);
		button('Move checkbox 1 down').focus();
		await user.keyboard('{Enter}');
		expect(values()).toEqual(['b', 'a', 'c']);
		expect(button('Move checkbox 2 down')).toHaveFocus();

		await user.keyboard('{Enter}');
		expect(values()).toEqual(['b', 'c', 'a']);
		// At the end the button is disabled, but keeps the focus.
		expect(button('Move checkbox 3 down')).toHaveFocus();
		expect(button('Move checkbox 3 down')).toHaveAttribute('aria-disabled', 'true');
		await user.keyboard('{Enter}');
		expect(values()).toEqual(['b', 'c', 'a']);

		button('Move checkbox 3 up').focus();
		await user.keyboard(' ');
		expect(values()).toEqual(['b', 'a', 'c']);
		expect(button('Move checkbox 2 up')).toHaveFocus();
	});

	it('removes a row and focuses the next text, else the add button', async () => {
		const { user } = setup(['a', 'b', 'c']);
		await user.click(button('Remove checkbox 2'));
		expect(values()).toEqual(['a', 'c']);
		expect(text(2)).toHaveFocus();

		await user.click(button('Remove checkbox 2'));
		expect(button('Add checkbox')).toHaveFocus();
	});

	it('shows a row error only after the row was touched', async () => {
		const { user } = setup(['a']);
		await user.click(button('Add checkbox'));
		expect(screen.queryByRole('alert')).toBeNull();

		await user.type(text(2), 'a');
		expect(screen.getByRole('alert')).toHaveTextContent(m['checkboxes.errorDuplicate']());
		await user.clear(text(2));
		expect(screen.getByRole('alert')).toHaveTextContent(m['checkboxes.errorBlank']());
	});

	it('shows the error of a new row that never had the focus once the editor is left', async () => {
		const { user } = setup();
		await user.click(button('Add checkbox'));
		expect(screen.queryByRole('alert')).toBeNull();
		await user.click(button('outside'));
		expect(screen.getByRole('alert')).toHaveTextContent(m['checkboxes.errorBlank']());
	});

	it('shows every error after a tried save', () => {
		setup(['', 'x'.repeat(10001)], { showErrors: true });
		expect(screen.getAllByRole('alert').map((el) => el.textContent)).toEqual([
			m['checkboxes.errorBlank'](),
			m['checkboxes.errorTooLong']({ max: 10000 })
		]);
	});

	it('says one time, when there is a row, that a consent is optional and alone', async () => {
		const { user } = setup();
		expect(screen.queryByText(m['checkboxes.adminConsentHint']())).toBeNull();
		await user.click(button('Add checkbox'));
		await user.click(button('Add checkbox'));
		expect(screen.getAllByText(m['checkboxes.adminConsentHint']())).toHaveLength(1);
	});

	it('shows the listing hint only when asked', () => {
		setup([], { showListingHint: true });
		expect(screen.getByText(m['checkboxes.adminIntroTier']())).toBeInTheDocument();
		expect(screen.getByText(m['checkboxes.adminListingHint']())).toBeInTheDocument();
	});

	it('says for an event that it cannot be on sale on the platform', () => {
		setup([], { showListingHint: true, scope: 'event' });
		expect(screen.getByText(m['checkboxes.adminListingHintEvent']())).toBeInTheDocument();
		expect(screen.queryByText(m['checkboxes.adminListingHint']())).toBeNull();
	});

	it('has no listing hint by default', () => {
		setup();
		expect(screen.queryByText(m['checkboxes.adminListingHint']())).toBeNull();
	});
});
