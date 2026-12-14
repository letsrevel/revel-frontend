import { render, screen } from '@testing-library/svelte';
import { describe, it, expect, vi } from 'vitest';
import GuestNameInputs from './GuestNameInputs.svelte';
import * as m from '$lib/paraglide/messages.js';

describe('GuestNameInputs group mode', () => {
	it('renders a visible label above each input and no placeholder', () => {
		render(GuestNameInputs, {
			props: {
				guestNames: ['', ''],
				isProcessing: false,
				guestNameError: '',
				idPrefix: 'g',
				groupSize: 2,
				showLead: true,
				showCompanions: true,
				onUpdateName: vi.fn(),
				onClearError: vi.fn()
			}
		});
		const label = m['groupTickets.buy.leadNameLabel']({ index: 1 });
		const text = screen.getByText(label);
		expect(text).not.toHaveClass('sr-only');
		expect(screen.getByLabelText(label)).not.toHaveAttribute('placeholder');
	});
});
