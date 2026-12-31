import { describe, it, expect } from 'vitest';
import type { EventDetailSchema } from '$lib/api/generated/types.gen';
import { VISIBILITY_DEFAULTS } from '$lib/utils/event-visibility';
import { buildTemplateEditDiff, type TemplateEditFormValues } from './template-edit-diff';
import { checkboxRowsFrom } from '$lib/components/events/admin/checkbox-draft';

function makeOriginal(overrides: Partial<EventDetailSchema> = {}): EventDetailSchema {
	return {
		id: 'evt_template',
		name: 'Weekly Run',
		event_type: 'public',
		visibility: 'public',
		check_in_lead_minutes: 45,
		visibility_settings: { ...VISIBILITY_DEFAULTS },
		...overrides
	} as EventDetailSchema;
}

function makeValues(overrides: Partial<TemplateEditFormValues> = {}): TemplateEditFormValues {
	return {
		name: 'Weekly Run',
		description: '',
		invitationMessage: '',
		eventType: 'public',
		visibility: 'public',
		address: '',
		maxAttendees: null,
		maxTicketsPerUser: null,
		checkInLeadMinutes: 45,
		flags: {
			waitlist_open: false,
			require_ticket_names: false,
			requires_full_profile: false,
			potluck_open: false,
			accept_invitation_requests: false,
			accept_rsvp_notes: false,
			can_attend_without_login: false,
			accept_guest_questionnaires: false,
			is_open_ended: false
		},
		visibilitySettings: { ...VISIBILITY_DEFAULTS },
		...overrides
	};
}

describe('buildTemplateEditDiff', () => {
	it('is empty when nothing changed, including a lead outside the presets', () => {
		expect(buildTemplateEditDiff(makeOriginal(), makeValues())).toEqual({});
	});

	it.each([0, 120])('holds only the changed lead (%i)', (checkInLeadMinutes) => {
		expect(buildTemplateEditDiff(makeOriginal(), makeValues({ checkInLeadMinutes }))).toEqual({
			check_in_lead_minutes: checkInLeadMinutes
		});
	});

	it('never holds the lead when the template has an exact opening time', () => {
		const original = makeOriginal({ check_in_starts_at: '2026-08-01T17:00:00Z' });
		expect(buildTemplateEditDiff(original, makeValues({ checkInLeadMinutes: 120 }))).toEqual({});
	});

	describe('guest questionnaires switch', () => {
		const guestOn = (accept: boolean) =>
			makeValues({
				flags: {
					...makeValues().flags,
					can_attend_without_login: true,
					accept_guest_questionnaires: accept
				}
			});

		it('sends true when the organizer turns the switch on', () => {
			const original = makeOriginal({ can_attend_without_login: true });
			expect(buildTemplateEditDiff(original, guestOn(true))).toEqual({
				accept_guest_questionnaires: true
			});
		});

		it('sends nothing for an unchanged switch that is on', () => {
			const original = makeOriginal({
				can_attend_without_login: true,
				accept_guest_questionnaires: true
			});
			expect(buildTemplateEditDiff(original, guestOn(true))).toEqual({});
		});

		it('sends false when guest attendance goes off while the stored switch was true', () => {
			const original = makeOriginal({
				can_attend_without_login: true,
				accept_guest_questionnaires: true
			});
			const values = makeValues({
				flags: {
					...makeValues().flags,
					can_attend_without_login: false,
					accept_guest_questionnaires: true
				}
			});
			expect(buildTemplateEditDiff(original, values)).toEqual({
				can_attend_without_login: false,
				accept_guest_questionnaires: false
			});
		});

		it('sends nothing for a hidden switch while guest attendance stays off', () => {
			const original = makeOriginal({
				can_attend_without_login: false,
				accept_guest_questionnaires: false
			});
			const values = makeValues({
				flags: { ...makeValues().flags, accept_guest_questionnaires: true }
			});
			expect(buildTemplateEditDiff(original, values)).toEqual({});
		});
	});

	it('trims text and sends null for cleared optional text', () => {
		const original = makeOriginal({ description: 'Old', address: 'Main St' });
		const values = makeValues({ name: ' New ', address: '  ' });
		expect(buildTemplateEditDiff(original, values)).toEqual({
			name: 'New',
			description: null,
			address: null
		});
	});
});

describe('buildTemplateEditDiff checkboxes (#1610)', () => {
	const checkboxes = [{ id: 'a', text: 'Rules\n', required: true }];
	const original = makeOriginal({ checkboxes });
	const diff = (rows: TemplateEditFormValues['checkboxes']) =>
		buildTemplateEditDiff(original, makeValues({ checkboxes: rows }));

	it('leaves an unchanged list out', () => {
		expect(diff(checkboxRowsFrom(checkboxes))).toEqual({});
	});

	it('sends a changed list and a cleared one', () => {
		const [row] = checkboxRowsFrom(checkboxes);
		expect(diff([{ ...row, required: false }])).toEqual({
			checkboxes: [{ text: 'Rules\n', required: false }]
		});
		expect(diff([])).toEqual({ checkboxes: [] });
	});
});
