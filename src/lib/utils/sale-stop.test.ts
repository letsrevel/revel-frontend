import { describe, it, expect } from 'vitest';
import { hasAdmissionQuestionnaire, hasRequiredCheckbox, saleBlock, stopsSale } from './sale-stop';

const open = { status: 'open', event_type: 'public', visibility: 'public' };

describe('stopsSale', () => {
	it('is true when the visibility hides the event', () => {
		expect(stopsSale(open, { ...open, visibility: 'private' })).toBe(true);
		expect(stopsSale(open, { ...open, visibility: 'unlisted' })).toBe(false);
	});

	it('is true when the event type is not public any more', () => {
		expect(stopsSale(open, { ...open, event_type: 'members-only' })).toBe(true);
	});

	it('is true for closing, cancelling and a new admission questionnaire', () => {
		expect(stopsSale(open, { ...open, status: 'closed' })).toBe(true);
		expect(stopsSale(open, { ...open, status: 'cancelled' })).toBe(true);
		expect(stopsSale(open, { ...open, hasAdmissionQuestionnaire: true })).toBe(true);
	});

	it('is true for a new required checkbox of the event', () => {
		expect(saleBlock({ ...open, hasRequiredCheckbox: true })).toBe('event_required_checkbox');
		expect(stopsSale(open, { ...open, hasRequiredCheckbox: true })).toBe(true);
		// The backend checks the checkbox before the questionnaire.
		const both = { ...open, hasRequiredCheckbox: true, hasAdmissionQuestionnaire: true };
		expect(saleBlock(both)).toBe('event_required_checkbox');
	});

	it('never stops the sale of a draft, but cancelling a draft does', () => {
		const draft = { ...open, status: 'draft' };
		expect(stopsSale(draft, { ...draft, visibility: 'private' })).toBe(false);
		expect(stopsSale(draft, { ...draft, status: 'cancelled' })).toBe(true);
	});

	it('is false when the saved event blocks already', () => {
		const hidden = { ...open, visibility: 'private' };
		expect(saleBlock(hidden)).toBe('event_hidden');
		expect(stopsSale(hidden, { ...hidden, event_type: 'private' })).toBe(false);
	});
});

describe('hasRequiredCheckbox', () => {
	it('counts only required boxes; an unset switch means required', () => {
		expect(hasRequiredCheckbox([{ required: false }, { required: true }])).toBe(true);
		expect(hasRequiredCheckbox([{}])).toBe(true);
		expect(hasRequiredCheckbox([{ required: false }])).toBe(false);
		expect(hasRequiredCheckbox(undefined)).toBe(false);
	});
});

describe('hasAdmissionQuestionnaire', () => {
	const q = (questionnaire_type: string, status = 'published') => ({
		questionnaire_type,
		questionnaire: { status }
	});

	it('counts only published admission questionnaires', () => {
		expect(hasAdmissionQuestionnaire([q('admission')])).toBe(true);
		expect(hasAdmissionQuestionnaire([q('feedback'), q('membership'), q('generic')])).toBe(false);
		expect(hasAdmissionQuestionnaire([q('admission', 'draft'), q('admission', 'ready')])).toBe(
			false
		);
	});
});
