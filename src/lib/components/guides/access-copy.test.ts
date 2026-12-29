import { afterAll, describe, expect, it } from 'vitest';
import { getLocale, locales, overwriteGetLocale } from '$lib/paraglide/runtime.js';
import * as m from '$lib/paraglide/messages.js';

// The Paraglide runtime is shared by the test files of a worker: put the getter back.
const originalGetLocale = getLocale;
afterAll(() => overwriteGetLocale(originalGetLocale));

// Since backend 3.36 the option also covers one ticket of a sold-out event (#1603).
const texts = () => ({
	formLabel: m['eventInvitationsAdmin.overrideMaxAttendees'](),
	formHint: m['eventInvitationsAdmin.overrideMaxAttendeesHint'](),
	listTitle: m['invitationListTab.overridesMaxAttendeesTitle'](),
	guestCard: m['invitationCard.privPriorityAccess'](),
	linkLabel: m['eventTokenModal.overrideAttendeeLimit'](),
	linkHint: m['eventTokenModal.overrideAttendeeLimitHint']()
});

// The earlier hint also named tickets ("no effect on tickets"), so look for "sold out".
const SOLD_OUT = /sold[ -]out|ausverkauft|esaurit|épuisé|agotad|esgot/i;
const TICKET_TYPE =
	/ticket type|Ticketkategorie|tipo di biglietto|type de billet|tipo de entrada|tipo de bilhete/i;
const RSVP_ONLY =
	/RSVP events only|nur RSVP|solo eventi con RSVP|RSVP uniquement|solo eventos con|apenas eventos com/i;

describe.each([...locales])('options of an invitation, %s', (locale) => {
	it('covers a sold-out ticket and no longer says that it is for RSVP events only', () => {
		overwriteGetLocale(() => locale);
		const t = texts();
		for (const text of Object.values(t)) expect(text).not.toMatch(RSVP_ONLY);
		for (const text of [t.formHint, t.listTitle, t.guestCard, t.linkHint]) {
			expect(text).toMatch(SOLD_OUT);
		}
		for (const text of [t.formHint, t.listTitle]) expect(text).toMatch(TICKET_TYPE);
		expect(t.linkHint).toBe(t.formHint);
	});

	it('describes the free ticket of an invitation link with the limits of the guide', () => {
		overwriteGetLocale(() => locale);
		const hint = m['eventTokenModal.waivePurchaseHint']();
		expect(hint.toLowerCase()).toBe(m['accessGuide.invitations.freeTicket']().toLowerCase());
	});
});

// A ban changes a "yes" to "no", takes the person off the waitlists and keeps the tickets (#1605).
const TICKETS_STAY =
	/tickets that they already have stay|vorhandene Tickets bleiben|biglietti che ha(?:nno)? già restano|billets qu'elles? (?:a|ont) déjà restent|entradas que ya tienen? se mantienen|bilhetes que já tem mantêm-se/i;
const YES_TO_NO =
	/“yes”.+“no”.+waitlists|„Ja“.+„Nein“.+Wartelisten|«sì».+«no».+liste d'attesa|« oui ».+« non ».+listes d'attente|«sí».+«no».+listas de espera|«Sim».+«Não».+listas de espera/;

describe.each([...locales])('ban and blacklist confirmations, %s', (locale) => {
	it('say what the ban changes and that the tickets stay', () => {
		overwriteGetLocale(() => locale);
		const name = 'Ada';
		for (const text of [
			m['manageMemberModal.banConfirmMessage'](),
			m['manageMemberModal.blacklistConfirmMessage'](),
			m['attendeesAdmin.blacklistDialogMessageWithSubscription']({ name }),
			m['eventTicketsAdmin.blacklistDialogMessage']({ name }),
			m['blacklistModal.description']()
		]) {
			expect(text).toMatch(TICKETS_STAY);
			expect(text).toMatch(YES_TO_NO);
		}
		expect(m['blacklistAdminPage.blacklistInfo']()).toMatch(TICKETS_STAY);
	});
});
