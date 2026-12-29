import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { userEvent } from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import InfoTip from './InfoTip.svelte';

const text = 'The explanation.';
const button = () => screen.getByRole('button', { name: 'About this' });
const tip = () => screen.queryByTestId('info-tip');

describe('InfoTip', () => {
	beforeEach(() => {
		render(InfoTip, { props: { label: 'About this', text } });
	});

	it('gives a screen reader the text also while it is closed', () => {
		expect(tip()).not.toBeInTheDocument();
		expect(button()).toHaveAccessibleDescription(text);
	});

	it('opens by tap, stays open when the page scrolls, and closes with Escape', async () => {
		const user = userEvent.setup();
		await user.pointer({ keys: '[TouchA]', target: button() });
		expect(await screen.findByTestId('info-tip')).toHaveTextContent(text);
		// By attribute: jsdom has no layout, so it counts the open popover as hidden.
		expect(tip()).toHaveAttribute('role', 'tooltip');
		expect(button()).not.toHaveAttribute('aria-haspopup');
		// A phone scrolls the page when it hides the keyboard after the tap.
		await fireEvent.scroll(document);
		await new Promise((resolve) => setTimeout(resolve, 50));
		expect(tip()).toBeInTheDocument();
		await user.keyboard('{Escape}');
		await waitFor(() => expect(tip()).not.toBeInTheDocument());
	});

	it('closes with a second tap', async () => {
		const user = userEvent.setup();
		await user.pointer({ keys: '[TouchA]', target: button() });
		await screen.findByTestId('info-tip');
		await user.pointer({ keys: '[TouchA]', target: button() });
		await waitFor(() => expect(tip()).not.toBeInTheDocument());
	});

	it.each(['{Enter}', ' '])('opens by keyboard with "%s", and keeps the focus', async (key) => {
		const user = userEvent.setup();
		await user.tab();
		await user.keyboard(key);
		expect(await screen.findByTestId('info-tip')).toHaveTextContent(text);
		// The library moves the focus one frame later.
		await new Promise((resolve) => setTimeout(resolve, 50));
		expect(button()).toHaveFocus();
	});

	it('stays open, and keeps the focus on the button, when the reader presses the text', async () => {
		const user = userEvent.setup();
		await user.click(button());
		await user.click(await screen.findByTestId('info-tip'));
		await new Promise((resolve) => setTimeout(resolve, 50));
		expect(tip()).toBeInTheDocument();
		expect(button()).toHaveFocus();
	});

	it('closes when the reader goes to another field, and leaves the focus there', async () => {
		const field = document.body.appendChild(document.createElement('input'));
		const user = userEvent.setup();
		await user.click(button());
		await screen.findByTestId('info-tip');
		await user.click(field);
		await waitFor(() => expect(tip()).not.toBeInTheDocument());
		await new Promise((resolve) => setTimeout(resolve, 50));
		expect(field).toHaveFocus();

		await user.click(button());
		await screen.findByTestId('info-tip');
		await user.tab();
		await waitFor(() => expect(tip()).not.toBeInTheDocument());
		field.remove();
	});
});
