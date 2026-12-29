import { describe, expect, it } from 'vitest';
import { locales, overwriteGetLocale } from '$lib/paraglide/runtime.js';
import * as m from '$lib/paraglide/messages.js';

// Since backend 3.36 the option also covers one ticket of a sold-out event (#1603).
const texts = () => ({
	formLabel: m['eventInvitationsAdmin.overrideMaxAttendees'](),
	formHint: m['eventInvitationsAdmin.overrideMaxAttendeesHint'](),
	listTitle: m['invitationListTab.overridesMaxAttendeesTitle'](),
	guestCard: m['invitationCard.privPriorityAccess'](),
	linkLabel: m['eventTokenModal.overrideAttendeeLimit'](),
	linkHint: m['eventTokenModal.overrideAttendeeLimitHint']()
});

const TICKET = /ticket|biglietto|billet|entrada|bilhete/i;
const RSVP_ONLY =
	/RSVP events only|nur RSVP|solo eventi con RSVP|RSVP uniquement|solo eventos con|apenas eventos com/i;

describe.each([...locales])('capacity option of an invitation, %s', (locale) => {
	it('names the ticket and no longer says that it is for RSVP events only', () => {
		overwriteGetLocale(() => locale);
		const t = texts();
		for (const text of Object.values(t)) expect(text).not.toMatch(RSVP_ONLY);
		for (const text of [t.formHint, t.listTitle, t.guestCard, t.linkHint]) {
			expect(text).toMatch(TICKET);
		}
		expect(t.linkHint).toBe(t.formHint);
	});
});
