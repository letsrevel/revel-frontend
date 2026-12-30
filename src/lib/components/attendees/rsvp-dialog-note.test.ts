/** The note field of the two staff dialogs: their own label, no placeholder. */
import { render, screen } from '@testing-library/svelte';
import { describe, it, expect, vi } from 'vitest';
import * as m from '$lib/paraglide/messages.js';
import type { ComponentProps } from 'svelte';
import CreateRsvpDialog from './CreateRsvpDialog.svelte';
import EditRsvpDialog from './EditRsvpDialog.svelte';

vi.mock('$lib/components/members/MemberCombobox.svelte', () => ({ default: () => undefined }));

const noop = vi.fn();

function expectNoteField(id: string, value: string) {
	const field = screen.getByRole('textbox', { name: m['attendeesAdmin.noteFieldLabel']() });

	expect(field).toHaveAttribute('id', id);
	expect(field).toHaveAttribute('maxlength', '500');
	expect(field).toHaveAttribute('rows', '3');
	expect(field).not.toHaveAttribute('placeholder');
	expect(field).toHaveValue(value);
	expect(field).toHaveAccessibleDescription(
		m['rsvpNoteDialog.counter']({ count: value.length, max: 500 })
	);
}

describe('staff RSVP dialogs', () => {
	it('has the note field in the create dialog', () => {
		render(CreateRsvpDialog, {
			props: {
				open: true,
				organization: {} as ComponentProps<typeof CreateRsvpDialog>['organization'],
				eventId: 'event-1',
				accessToken: null,
				isPending: false,
				onSubmit: noop,
				onCancel: noop
			}
		});

		expectNoteField('create-rsvp-note', '');
	});

	it('has the note field, with the stored note, in the edit dialog', () => {
		render(EditRsvpDialog, {
			props: {
				open: true,
				rsvp: {
					id: 'r1',
					status: 'yes',
					note: 'by phone',
					user: { id: 'u1', display_name: 'Ada Byron' }
				} as unknown as ComponentProps<typeof EditRsvpDialog>['rsvp'],
				selectedStatus: 'yes',
				selectedNote: 'by phone',
				isPending: false,
				allowYes: true,
				onSubmit: noop,
				onCancel: noop
			}
		});

		expectNoteField('edit-rsvp-note', 'by phone');
	});
});
