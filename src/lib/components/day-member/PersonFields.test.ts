import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi } from 'vitest';
import * as m from '$lib/paraglide/messages.js';
import PersonFields from './PersonFields.svelte';

const person = { fullName: 'Ada', email: 'ada@example.com' };
const nameField = () => screen.getByLabelText(m['dayMember.personName']());
const emailField = () => screen.getByLabelText(m['dayMember.personEmail']());

describe('PersonFields', () => {
	it('shows the values, without autofill, and reports each change', async () => {
		const onChange = vi.fn();
		render(PersonFields, { props: { idPrefix: 'p1', person, onChange } });

		expect(nameField()).toHaveValue('Ada');
		expect(nameField()).toHaveAttribute('autocomplete', 'off');
		expect(emailField()).toHaveAttribute('autocomplete', 'off');
		expect(nameField()).toHaveAttribute('id', 'p1-full-name');
		expect(nameField()).not.toHaveAttribute('aria-invalid');

		await userEvent.type(nameField(), '!');
		expect(onChange).toHaveBeenLastCalledWith({ ...person, fullName: 'Ada!' });
	});

	it('ties each error to its own field', () => {
		render(PersonFields, {
			props: { idPrefix: 'p1', person, onChange: vi.fn(), errors: { email: 'duplicate' } }
		});

		expect(nameField()).not.toHaveAttribute('aria-invalid');
		expect(emailField()).toHaveAttribute('aria-invalid', 'true');
		expect(emailField()).toHaveAccessibleDescription(m['dayMember.errorDuplicate']());
	});

	it('can be disabled', () => {
		render(PersonFields, {
			props: { idPrefix: 'p1', person, onChange: vi.fn(), disabled: true }
		});
		expect(nameField()).toBeDisabled();
		expect(emailField()).toBeDisabled();
	});
});
