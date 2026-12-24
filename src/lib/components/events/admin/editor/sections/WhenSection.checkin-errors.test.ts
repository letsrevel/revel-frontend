import { render, screen, within } from '@testing-library/svelte';
import { describe, it, expect, vi } from 'vitest';
import WhenSection from './WhenSection.svelte';

const formData = {
	name: 'Party',
	start: '2030-06-01T18:00',
	end: '2030-06-01T23:00',
	requires_ticket: true,
	check_in_starts_at: null,
	check_in_ends_at: '2030-06-01T16:00',
	check_in_lead_minutes: 60
};

function mount(validationErrors: Record<string, string>) {
	render(WhenSection, {
		props: { formData, validationErrors, mode: 'edit', onUpdate: vi.fn() }
	});
}

describe('WhenSection: check-in refusals (be#1996)', () => {
	it('shows the lead error at the "Check-in opens" select', () => {
		mount({ check_in_lead_minutes: 'Lead refused.' });
		const select = document.getElementById('check-in-opens');
		expect(select).toHaveAttribute('aria-invalid', 'true');
		expect(document.getElementById('check-in-opens-error')).toHaveTextContent('Lead refused.');
	});

	it('shows the end error at the closing field', () => {
		mount({ check_in_ends_at: 'Ends too early.' });
		const input = document.getElementById('check-in-ends');
		expect(input).toHaveAttribute('aria-invalid', 'true');
		expect(input).toHaveAttribute('aria-describedby', 'check-in-ends-error');
		expect(document.getElementById('check-in-ends-error')).toHaveTextContent('Ends too early.');
	});

	it('links the check-in warning to the select, which exists without an exact time', () => {
		mount({});
		expect(document.getElementById('check-in-starts')).toBeNull();
		const warnings = screen.getByRole('list');
		expect(within(warnings).getByRole('link')).toHaveAttribute('href', '#check-in-opens');
	});
});
