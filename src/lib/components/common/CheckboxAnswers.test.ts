import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import type { ComponentProps } from 'svelte';
import CheckboxAnswers from './CheckboxAnswers.svelte';

const short = {
	id: 'rules',
	text: 'I accept the [house rules](/rules) of this place',
	required: true
};
const plain = { id: 'photo', text: 'Photos are fine', required: false };
const long = { id: 'terms', text: 'First part.\n\nSecond [part](/terms).', required: true };

type Props = ComponentProps<typeof CheckboxAnswers>;

function setup(overrides: Partial<Props> = {}) {
	const onToggle = vi.fn();
	const props: Props = {
		legend: 'For this event',
		boxes: [short, plain],
		ticks: {},
		onToggle,
		idPrefix: 'one',
		...overrides
	};
	return { onToggle, user: userEvent.setup(), ...render(CheckboxAnswers, { props }) };
}

const boxes = (): HTMLInputElement[] => screen.getAllByRole('checkbox');

describe('CheckboxAnswers', () => {
	it('renders nothing without boxes', () => {
		const { container } = setup({ boxes: [] });
		expect(container.querySelector('fieldset')).toBeNull();
	});

	it('starts unticked, in a named group, and says required or optional', () => {
		setup();
		expect(screen.getByRole('group', { name: 'For this event' })).toBeInTheDocument();
		for (const box of boxes()) expect(box).not.toBeChecked();
		expect(boxes()[0]).toHaveAccessibleDescription('required');
		expect(boxes()[1]).toHaveAccessibleDescription('optional');
		expect(boxes()[1]).toHaveAccessibleName('Photos are fine');
	});

	it('shows the ticks that it gets', () => {
		setup({ ticks: { photo: true } });
		expect(boxes()[0]).not.toBeChecked();
		expect(boxes()[1]).toBeChecked();
	});

	it('ticks on a click on the text, not on a click on a link in it', async () => {
		const { onToggle } = setup();
		const link = screen.getByRole('link', { name: 'house rules' });
		expect(link).toHaveAttribute('target', '_blank');
		expect(link).toHaveAttribute('rel', 'noopener noreferrer');

		// Native clicks: jsdom follows the HTML rule that a link inside a label
		// does not activate the control. user-event's own label handling does not.
		await fireEvent.click(link);
		expect(boxes()[0]).not.toBeChecked();
		expect(onToggle).not.toHaveBeenCalled();

		await fireEvent.click(screen.getByText('I accept the', { exact: false }));
		expect(boxes()[0]).toBeChecked();
		expect(onToggle).toHaveBeenCalledExactlyOnceWith('rules', true);
	});

	it('says once that links open in a new tab, only when there is a link', () => {
		const { unmount } = setup({ boxes: [short, long] });
		expect(screen.getAllByText('Links open in a new tab.')).toHaveLength(1);
		unmount();
		setup({ boxes: [plain] });
		expect(screen.queryByText('Links open in a new tab.')).toBeNull();
	});

	it('keeps DOM ids apart for the same box in two groups', () => {
		setup({ boxes: [plain] });
		setup({ boxes: [plain], idPrefix: 'two' });
		expect(new Set(boxes().map((box) => box.id)).size).toBe(2);
	});

	it('puts a long text in a named scroll box and does not read it as the name', () => {
		setup({ boxes: [plain, long] });
		const region = screen.getByRole('region', { name: 'Text of checkbox 2' });
		expect(region).toHaveAttribute('tabindex', '0');
		expect(region).toHaveTextContent('Second part.');
		expect(region.querySelector('a')).toHaveAttribute('target', '_blank');
		expect(boxes()[1]).toHaveAccessibleName('I agree to the text above');
		expect(boxes()[1]).toHaveAccessibleDescription('Text of checkbox 2 required');
	});

	it('marks the boxes with an error and focuses the first in display order', () => {
		const { component } = setup({ boxes: [plain, short, long], errorIds: ['terms', 'rules'] });
		const [photo, rules, terms] = boxes();
		expect(photo).not.toHaveAttribute('aria-invalid');
		expect(rules).toHaveAttribute('aria-invalid', 'true');
		expect(terms).toHaveAttribute('aria-invalid', 'true');
		expect(rules).toHaveAccessibleDescription('required Tick this box to continue.');
		expect(screen.getAllByRole('alert')).toHaveLength(2);

		component.focusFirstError();
		expect(rules).toHaveFocus();
	});

	it('keeps a locked box as sent: no click, Space or label changes it', async () => {
		const { user, onToggle } = setup({
			boxes: [short, plain],
			ticks: { rules: false },
			locked: { rules: true, photo: false },
			lockedReason: 'Already reserved.'
		});
		const [rules, photo] = boxes();
		const changed = vi.fn();
		rules.addEventListener('change', changed);

		expect(rules).toBeChecked();
		expect(photo).not.toBeChecked();
		expect(rules).toHaveAttribute('aria-disabled', 'true');
		expect(rules).not.toBeDisabled();
		expect(rules).toHaveAccessibleDescription('required Already reserved.');
		expect(screen.getAllByText('Already reserved.')).toHaveLength(1);

		await user.click(rules);
		expect(rules).toBeChecked();
		expect(rules).toHaveFocus();
		await user.keyboard(' ');
		expect(rules).toBeChecked();
		await user.click(screen.getByText('Photos are fine'));
		expect(photo).not.toBeChecked();
		expect(changed).not.toHaveBeenCalled();
		expect(onToggle).not.toHaveBeenCalled();
		expect(screen.getByRole('link', { name: 'house rules' })).toHaveAttribute('href', '/rules');
	});

	it('locks only the boxes that were sent', async () => {
		const { user, onToggle } = setup({ locked: { rules: true }, lockedReason: 'Reserved.' });
		expect(boxes()[1]).not.toHaveAttribute('aria-disabled');
		await user.click(boxes()[1]);
		expect(onToggle).toHaveBeenCalledExactlyOnceWith('photo', true);
	});

	it('disables the inputs', () => {
		setup({ disabled: true });
		for (const box of boxes()) expect(box).toBeDisabled();
	});
});
