import { render, screen } from '@testing-library/svelte';
import { userEvent } from '@testing-library/user-event';
import { describe, it, expect } from 'vitest';
import { tick } from 'svelte';
import * as m from '$lib/paraglide/messages.js';
import PronounsFieldHarness from './PronounsFieldHarness.test.svelte';

const LABEL = m['profilePage.pronounsLabel']();
const CUSTOM = m['profilePage.pronounsCustomOption']();
const BACK = m['profilePage.chooseCommonOptions']();

function setup(initial = '', name: string | undefined = 'pronouns') {
	const seen: string[] = [];
	const { container } = render(PronounsFieldHarness, {
		props: { initial, label: LABEL, name, onValue: (value: string) => seen.push(value) }
	});
	return {
		user: userEvent.setup(),
		seen,
		value: () => seen[seen.length - 1],
		submitted: () =>
			new FormData(container.querySelector('form') as HTMLFormElement).getAll('pronouns')
	};
}

const select = () => screen.getByRole<HTMLSelectElement>('combobox', { name: LABEL });
const textbox = () => screen.getByRole<HTMLInputElement>('textbox', { name: LABEL });

describe('PronounsField', () => {
	it('picks a suggestion', async () => {
		const { user, value } = setup();
		await user.selectOptions(select(), 'they/them');
		expect(value()).toBe('they/them');
		expect(select().value).toBe('they/them');
		expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
	});

	it('takes a custom text with a space', async () => {
		const { user, value } = setup();
		await user.selectOptions(select(), CUSTOM);
		await user.type(textbox(), 'xe or ze');
		expect(value()).toBe('xe or ze');
		expect(textbox().value).toBe('xe or ze');
		expect(textbox()).toHaveAttribute('id', 'pronouns');
		expect(textbox()).toHaveAttribute('maxlength', '100');
	});

	it('empties the value on the way back to the suggestions', async () => {
		const { user, value } = setup();
		await user.selectOptions(select(), CUSTOM);
		await user.type(textbox(), 'xe');
		await user.click(screen.getByRole('button', { name: BACK }));
		expect(value()).toBe('');
		expect(select().value).toBe('');
		expect(select()).toHaveAttribute('id', 'pronouns-select');
	});

	it('opens the text input for a value outside the list', () => {
		setup('ze/zir');
		expect(textbox().value).toBe('ze/zir');
		expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
	});

	it('keeps the text input while a saved value is edited to empty or to a suggestion', async () => {
		const { user } = setup('ze/zir');
		await user.clear(textbox());
		await user.type(textbox(), 'he/him');
		expect(textbox().value).toBe('he/him');
		expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
	});

	it('keeps the same input when the only effect of a key press is the new value', async () => {
		const { value } = setup('ze/zir');
		const input = textbox();
		input.focus();
		// A browser updates the page between two listeners of one event, jsdom does not. So stop
		// the event at the input: no handler of the page can come later to repair the state.
		input.addEventListener('input', (event) => event.stopPropagation());
		input.value = '';
		input.dispatchEvent(new Event('input', { bubbles: true }));
		await tick();

		expect(value()).toBe('');
		expect(textbox()).toBe(input);
		expect(input).toHaveFocus();
	});

	it.each(['', 'ze/zir'])('does not take the focus on the first render (%j)', async (initial) => {
		setup(initial);
		await Promise.resolve();
		expect(document.body).toHaveFocus();
	});

	it('moves the focus to the new control on both swaps', async () => {
		const { user } = setup();
		await user.selectOptions(select(), CUSTOM);
		expect(textbox()).toHaveFocus();
		await user.click(screen.getByRole('button', { name: BACK }));
		expect(select()).toHaveFocus();
	});

	it('never gives the parent the value "custom"', async () => {
		const { user, seen, submitted } = setup('she/her');
		await user.selectOptions(select(), CUSTOM);
		expect(submitted()).toEqual(['']);
		await user.click(screen.getByRole('button', { name: BACK }));
		await user.selectOptions(select(), CUSTOM);
		expect(seen).not.toContain('custom');
	});

	it('submits the value with the form in both modes', async () => {
		const { user, submitted } = setup();
		await user.selectOptions(select(), 'she/her');
		expect(submitted()).toEqual(['she/her']);
		await user.selectOptions(select(), CUSTOM);
		await user.type(textbox(), 'xe or ze');
		expect(submitted()).toEqual(['xe or ze']);
	});

	it('submits nothing without a name', async () => {
		const { user, submitted } = setup('', '');
		await user.selectOptions(select(), 'she/her');
		expect(submitted()).toEqual([]);
		await user.selectOptions(select(), CUSTOM);
		expect(submitted()).toEqual([]);
	});

	it.each(['', 'ze/zir'])('connects the error to the control (%j)', (initial) => {
		render(PronounsFieldHarness, { props: { initial, label: LABEL, error: 'Too long' } });
		const control = initial ? textbox() : select();
		expect(control).toHaveAttribute('aria-invalid', 'true');
		expect(control).toHaveAccessibleDescription('Too long');
		expect(screen.getByRole('alert')).toHaveTextContent('Too long');
	});
});
