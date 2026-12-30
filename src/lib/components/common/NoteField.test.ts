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
