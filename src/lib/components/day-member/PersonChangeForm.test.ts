import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi } from 'vitest';
import * as m from '$lib/paraglide/messages.js';
import PersonChangeForm from './PersonChangeForm.svelte';

const initial = { fullName: 'Ada', email: 'ada@example.com' };
const nameField = () => screen.getByLabelText(m['dayMember.personName']());
const emailField = () => screen.getByLabelText(m['dayMember.personEmail']());
const save = () => screen.getByRole('button', { name: m['dayMember.savePerson']() });
const cancel = () => screen.queryByRole('button', { name: m['dayMember.cancelChange']() });

function setup(extra: Record<string, unknown> = {}) {
	const onSave = vi.fn();
	render(PersonChangeForm, {
		props: { idPrefix: 'p1', initial, changesLeft: 2, onSave, ...extra } as never
	});
	return { onSave, user: userEvent.setup() };
}

describe('PersonChangeForm', () => {
	it('says nothing about an old QR code when the ticket has no person', () => {
		setup({ current: { fullName: null, email: null } });
		expect(screen.queryByText(m['dayMember.changeHint']())).not.toBeInTheDocument();
	});

	it('shows the hint and the changes left, and Cancel only with onCancel', () => {
		setup({ current: initial });
		expect(screen.getByText(m['dayMember.changeHint']())).toBeInTheDocument();
		expect(screen.getByText(m['dayMember.changesLeft']({ count: 2 }))).toBeInTheDocument();
		expect(cancel()).not.toBeInTheDocument();
	});

	it('calls onCancel', async () => {
		const onCancel = vi.fn();
		const { user, onSave } = setup({ onCancel });
		await user.click(cancel() as HTMLElement);
		expect(onCancel).toHaveBeenCalledOnce();
		expect(onSave).not.toHaveBeenCalled();
	});

	it('does not check while the user types', async () => {
		const { user } = setup();
		await user.clear(nameField());
		await user.type(nameField(), '42');
		expect(nameField()).not.toHaveAttribute('aria-invalid');
	});

	it('checks on submit and focuses the first wrong field', async () => {
		const { user, onSave } = setup();
		await user.clear(emailField());
		await user.type(emailField(), 'nope');
		await user.click(save());
		expect(onSave).not.toHaveBeenCalled();
		expect(emailField()).toHaveFocus();

		await user.clear(nameField());
		await user.click(save());
		expect(nameField()).toHaveFocus();
		expect(nameField()).toHaveAccessibleDescription(m['dayMember.errorNameRequired']());
	});

	it('saves the normalized person', async () => {
		const { user, onSave } = setup({ current: initial });
		await user.clear(nameField());
		await user.type(nameField(), ' O’Brien ');
		await user.click(save());
		expect(onSave).toHaveBeenCalledExactlyOnceWith({
			fullName: "O'Brien",
			email: 'ada@example.com'
		});
	});

	it('sends nothing for the stored person, and says so', async () => {
		const { user, onSave } = setup({ current: initial });
		await user.clear(emailField());
		await user.type(emailField(), ' ADA@Example.com ');
		await user.click(save());
		expect(onSave).not.toHaveBeenCalled();
		expect(screen.getByRole('status')).toHaveTextContent(m['dayMember.unchangedPerson']());

		await user.type(nameField(), 'm');
		expect(screen.getByRole('status').textContent).toBe('');
	});

	it('ignores a second submit while one runs', async () => {
		let finish: (() => void) | undefined;
		const onSave = vi.fn(() => new Promise<void>((resolve) => (finish = resolve)));
		const { user } = setup({ onSave });
		await user.click(save());
		expect(save()).toBeDisabled();
		save().closest('form')?.requestSubmit();
		expect(onSave).toHaveBeenCalledOnce();
		finish?.();
		await vi.waitFor(() => expect(save()).toBeEnabled());
	});

	it('announces a failed request and keeps the values', async () => {
		const { user } = setup({ onSave: vi.fn().mockRejectedValue(new Error('down')) });
		await user.click(save());
		expect(await screen.findByRole('alert')).toHaveTextContent(m['dayMember.errorSave']());
		expect(nameField()).toHaveValue('Ada');
	});

	it('shows the refusals of the server and focuses the field', async () => {
		setup({ serverErrors: { email: 'is_buyer' } });
		await vi.waitFor(() => expect(emailField()).toHaveFocus());
		expect(emailField()).toHaveAccessibleDescription(m['dayMember.errorIsBuyer']());
	});
});
