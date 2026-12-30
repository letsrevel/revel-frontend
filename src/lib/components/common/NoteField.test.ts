import { render, screen } from '@testing-library/svelte';
import { userEvent } from '@testing-library/user-event';
import { describe, it, expect } from 'vitest';
import * as m from '$lib/paraglide/messages.js';
import NoteField from './NoteField.svelte';

describe('NoteField', () => {
	it.each([200, 500])('applies the limit of %i to the textarea and the counter', async (max) => {
		const user = userEvent.setup();
		render(NoteField, { props: { value: '', id: 'note', maxLength: max } });
		const field = screen.getByRole('textbox', { name: m['rsvpNoteDialog.noteLabel']() });

		expect(field).toHaveAttribute('maxlength', String(max));
		expect(field).toHaveAccessibleDescription(m['rsvpNoteDialog.counter']({ count: 0, max }));

		await user.type(field, 'Hi you');
		expect(field).toHaveAccessibleDescription(m['rsvpNoteDialog.counter']({ count: 6, max }));
	});
});

describe('NoteField texts', () => {
	it('has the label and the placeholder of the own note by default', () => {
		render(NoteField, { props: { value: '', id: 'note', maxLength: 200 } });

		expect(screen.getByRole('textbox', { name: m['rsvpNoteDialog.noteLabel']() })).toHaveAttribute(
			'placeholder',
			m['rsvpNoteDialog.notePlaceholder']()
		);
	});

	it('takes another label and another placeholder', () => {
		render(NoteField, {
			props: { value: '', id: 'note', maxLength: 200, label: 'Staff', placeholder: 'Type' }
		});

		expect(screen.getByRole('textbox', { name: 'Staff' })).toHaveAttribute('placeholder', 'Type');
	});

	it('has no placeholder for `null`', () => {
		render(NoteField, {
			props: { value: '', id: 'note', maxLength: 200, placeholder: null }
		});

		expect(screen.getByRole('textbox')).not.toHaveAttribute('placeholder');
	});
});
