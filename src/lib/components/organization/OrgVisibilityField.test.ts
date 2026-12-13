import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/svelte';
import OrgVisibilityField from './OrgVisibilityField.svelte';

const base = { value: 'public' as const, warnings: [], organizationId: 'org-1' };

describe('OrgVisibilityField', () => {
	it('shows no error by default', () => {
		render(OrgVisibilityField, { props: base });
		const select = screen.getByRole('combobox', { name: /visibility/i });
		expect(select).not.toHaveAttribute('aria-invalid');
		expect(select).not.toHaveAttribute('aria-describedby');
		expect(screen.queryByRole('alert')).toBeNull();
	});

	it('renders the error as an alert and links it to the select', () => {
		render(OrgVisibilityField, { props: { ...base, error: 'Choose a more visible option.' } });
		const alert = screen.getByRole('alert');
		expect(alert).toHaveTextContent('Choose a more visible option.');
		const select = screen.getByRole('combobox', { name: /visibility/i });
		expect(select).toHaveAttribute('aria-invalid', 'true');
		expect(select).toHaveAttribute('aria-describedby', alert.id);
		expect(select).toHaveAttribute('name', 'visibility');
	});
});
