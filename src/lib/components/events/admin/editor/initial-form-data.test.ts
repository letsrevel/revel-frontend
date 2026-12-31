import { describe, expect, it } from 'vitest';
import type { EventDetailSchema } from '$lib/api/generated/types.gen';
import { initialEditorFormData } from './initial-form-data';

type Input = Parameters<typeof initialEditorFormData>[0];

function formDataOf(event: Partial<EventDetailSchema>) {
	return initialEditorFormData({ existingEvent: event, organization: {} } as Input);
}

// The editor sends the whole form: a stored value that is not loaded is lost on save.
describe('initialEditorFormData: accept_guest_questionnaires', () => {
	it.each([true, false])('loads the stored value %s', (value) => {
		expect(formDataOf({ accept_guest_questionnaires: value }).accept_guest_questionnaires).toBe(
			value
		);
	});
});
