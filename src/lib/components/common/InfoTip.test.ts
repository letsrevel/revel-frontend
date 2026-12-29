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

	it('opens by tap and closes with Escape', async () => {
		const user = userEvent.setup();
		await user.pointer({ keys: '[TouchA]', target: button() });
		expect(await screen.findByTestId('info-tip')).toHaveTextContent(text);
		expect(button()).toHaveAccessibleDescription(text);
		await user.keyboard('{Escape}');
		await waitFor(() => expect(tip()).not.toBeInTheDocument());
	});

	it.each(['{Enter}', ' '])('opens again by keyboard with "%s" after Escape', async (key) => {
		const user = userEvent.setup();
		await user.tab();
		expect(button()).toHaveFocus();
		await user.keyboard('{Escape}');
		await waitFor(() => expect(tip()).not.toBeInTheDocument());
		await user.keyboard(key);
		expect(await screen.findByTestId('info-tip')).toHaveTextContent(text);
	});

	it('closes when the focus leaves', async () => {
		await userEvent.setup().click(button());
		await screen.findByTestId('info-tip');
		await fireEvent.blur(button());
		await waitFor(() => expect(tip()).not.toBeInTheDocument());
	});
});
