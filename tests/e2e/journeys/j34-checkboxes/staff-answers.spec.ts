import type { Locator, Page } from '@playwright/test';
import { test, expect } from '../../support/fixtures';
import {
	createOrganization,
	createTicketedEvent,
	createTicketTier,
	createVerifiedUser,
	deleteDefaultTier,
	type ThrowawayUser
} from '../../support/factories';
import { ApiClient } from '../../support/api';
import {
	assertStored,
	type Box,
	EVENT_LEGEND,
	expectNoAxeViolations,
	expectStoredAnswers,
	tierLegend,
	updateEventCheckboxes,
	updateTierCheckboxes
} from '../../support/checkboxes';
import {
	createDayMembershipTier,
	hasHorizontalOverflow,
	openPersonSheet,
	registerPath
} from '../../support/member-register';
import { authenticateContext } from '../../support/session';
import { gotoHydrated, waitForClientAuth } from '../../support/navigation';
import { shot } from '../../support/screenshots';

// J34 (#1610), journey (h): staff read the answers that were stored with a
// ticket, an RSVP and a member register entry. The organizer then edits the
// boxes, and staff still read the OLD texts. The buyer's part goes through the
// API with the account checkout; the staff part goes through the UI. A throwaway
// organization, because the ticket type grants a day membership.

test.use({ screenshot: 'only-on-failure', trace: 'retain-on-failure' });

const TIER_NAME = 'Box Day Entry';
const HOUSE_RULES = 'I accept the house rules.';
const PHOTOS = 'You may take photos of me at the event.';
// A long link with no place to break: it must not widen the dialog.
const AGE_URL = `https://example.com/${'agerules'.repeat(20)}`;
const AGE = `I am at least 18 years old: ${AGE_URL}`;
const RSVP_RULES = 'I will bring my own cup.';
const NEW_HOUSE_RULES = 'I accept the new house rules.';
const NEW_AGE = 'I am at least 21 years old.';
const NEW_RSVP_RULES = 'I will bring my own plate.';

const TICKET_BOXES = {
	event: [
		{ text: HOUSE_RULES, required: true },
		{ text: PHOTOS, required: false }
	],
	tier: [{ text: AGE, required: true }]
};
const RSVP_BOXES = [{ text: RSVP_RULES, required: true }];

async function eventBoxesOf(owner: ThrowawayUser, eventId: string): Promise<Box[] | undefined> {
	const api = await ApiClient.login(owner.email, owner.password);
	return (await api.get<{ checkboxes?: Box[] }>(`/api/events/${eventId}`)).checkboxes;
}

/** A buyer with a ticket and an RSVP, both with answers, and the boxes edited afterwards. */
async function arrange() {
	const [org, buyer] = await Promise.all([
		createOrganization({ publicVisibility: true }),
		createVerifiedUser('StoredAnswers')
	]);
	const owner = org.owner;
	const dayTier = await createDayMembershipTier(owner, org.slug, 'Day member boxes');
	const event = await createTicketedEvent({
		owner,
		orgSlug: org.slug,
		freeTier: false,
		event: { require_ticket_names: false, checkboxes: TICKET_BOXES.event }
	});
	await deleteDefaultTier(event.id, owner);
	const tier = await createTicketTier(
		event.id,
		{
			name: TIER_NAME,
			payment_method: 'free',
			price: '0.00',
			seat_assignment_mode: 'none',
			grants_membership_tier_id: dayTier.id,
			max_tickets_per_user: 1,
			checkboxes: TICKET_BOXES.tier
		},
		owner
	);
	const rsvpEvent = await createTicketedEvent({
		owner,
		orgSlug: org.slug,
		freeTier: false,
		event: { requires_ticket: false, checkboxes: RSVP_BOXES }
	});

	const ownerClient = await ApiClient.login(owner.email, owner.password);
	const tiers = await ownerClient.get<Array<{ id: string; checkboxes?: Box[] }>>(
		`/api/events/${event.id}/tickets/tiers`
	);
	const eventBoxes = assertStored(await eventBoxesOf(owner, event.id), TICKET_BOXES.event, 'Event');
	const tierBoxes = assertStored(
		tiers.find((t) => t.id === tier.id)?.checkboxes,
		TICKET_BOXES.tier,
		'Tier list'
	);
	const rsvpBoxes = assertStored(await eventBoxesOf(owner, rsvpEvent.id), RSVP_BOXES, 'RSVP event');

	const buyerName = `${buyer.firstName} ${buyer.lastName}`;
	const buyerClient = await ApiClient.login(buyer.email, buyer.password);
	const checkout = await buyerClient.post<{ tickets?: Array<{ id: string }> }>(
		`/api/events/${event.id}/checkout`,
		{
			items: [
				{
					tier_id: tier.id,
					tickets: [{ guest_name: buyerName }],
					checkboxes: [{ id: tierBoxes[0].id, accepted: true }]
				}
			],
			checkboxes: [
				{ id: eventBoxes[0].id, accepted: true },
				{ id: eventBoxes[1].id, accepted: false }
			]
		}
	);
	const ticketId = checkout.tickets?.[0]?.id;
	expect(ticketId, 'the checkout must give a ticket').toBeTruthy();
	await buyerClient.post(`/api/events/${rsvpEvent.id}/rsvp/yes`, {
		checkboxes: [{ id: rsvpBoxes[0].id, accepted: true }]
	});

	// The organizer edits every box after the answers.
	await updateEventCheckboxes(
		event.id,
		[
			{ text: NEW_HOUSE_RULES, required: true },
			{ text: PHOTOS, required: false }
		],
		owner
	);
	await updateTierCheckboxes(event.id, tier.id, [{ text: NEW_AGE, required: true }], owner);
	await updateEventCheckboxes(rsvpEvent.id, [{ text: NEW_RSVP_RULES, required: true }], owner);

	await expectStoredAnswers(
		event.id,
		ticketId as string,
		[
			{ text: eventBoxes[0].text, accepted: true },
			{ text: eventBoxes[1].text, accepted: false },
			{ text: tierBoxes[0].text, accepted: true }
		],
		owner
	);

	return { org, owner, event, rsvpEvent, buyerName };
}

async function open(page: Page, path: string): Promise<void> {
	await gotoHydrated(page, path);
	await waitForClientAuth(page);
}

function answersDialog(page: Page, name: string): Locator {
	return page.getByRole('dialog', { name: `Checkbox answers of ${name}`, exact: true });
}

/** The entry of one stored text. */
function entry(dialog: Locator, text: string): Locator {
	return dialog.getByRole('listitem').filter({ hasText: text });
}

/** The old texts of the ticket (or register entry), with the ticks of the buyer. */
async function expectTicketTexts(dialog: Locator): Promise<void> {
	const forEvent = dialog.getByRole('region', { name: EVENT_LEGEND, exact: true });
	const forTier = dialog.getByRole('region', { name: tierLegend(TIER_NAME), exact: true });
	await expect(entry(forEvent, HOUSE_RULES).getByText('Ticked', { exact: true })).toBeVisible();
	await expect(entry(forEvent, PHOTOS).getByText('Not ticked', { exact: true })).toBeVisible();
	await expect(
		entry(forTier, 'I am at least 18 years old').getByText('Ticked', { exact: true })
	).toBeVisible();
	await expect(forTier.getByRole('link', { name: AGE_URL })).toHaveAttribute('target', '_blank');
	await expect(dialog.getByText(NEW_HOUSE_RULES)).toHaveCount(0);
	await expect(dialog.getByText(NEW_AGE)).toHaveCount(0);
	await expect(dialog.getByRole('checkbox')).toHaveCount(0);
}

/** Neither the dialog nor the page scrolls sideways. */
async function expectNoSidewaysScroll(page: Page, dialog: Locator): Promise<void> {
	const overflow = await dialog
		.getByTestId('stored-answers-scroll')
		.evaluate((element) => element.scrollWidth - element.clientWidth);
	expect(overflow, 'the answers fit the width').toBeLessThanOrEqual(0);
	expect(await hasHorizontalOverflow(page)).toBe(false);
}

test.describe('J34 staff read the stored checkbox answers @p1', () => {
	test('ticket, RSVP and register entry keep the old texts', async ({
		browser,
		isMobile
	}, testInfo) => {
		test.setTimeout(240_000);
		const { org, owner, event, rsvpEvent, buyerName } = await arrange();
		const context = await browser.newContext();
		await authenticateContext(context, owner);
		const page = await context.newPage();
		// The narrowest width that WCAG asks for.
		if (isMobile) await page.setViewportSize({ width: 320, height: 720 });
		const dialog = answersDialog(page, buyerName);

		try {
			// The ticket.
			await open(page, `/org/${org.slug}/admin/events/${event.id}/tickets`);
			await page
				.getByRole('button', { name: /more actions/i })
				.filter({ visible: true })
				.click();
			await page.getByRole('menuitem', { name: 'Checkbox answers' }).click();
			await expect(dialog).toBeVisible();
			await expectTicketTexts(dialog);
			await expectNoSidewaysScroll(page, dialog);
			await expectNoAxeViolations(dialog, 'the answers of a ticket');
			await shot(
				page,
				testInfo,
				'70-staff-ticket-answers',
				dialog.getByTestId('stored-answers-scroll')
			);
			await page.keyboard.press('Escape');
			await expect(dialog).toBeHidden();

			// The RSVP.
			await open(page, `/org/${org.slug}/admin/events/${rsvpEvent.id}/attendees`);
			await page
				.getByRole('button', { name: `Checkbox answers of ${buyerName}` })
				.filter({ visible: true })
				.click();
			await expect(dialog).toBeVisible();
			await expect(entry(dialog, RSVP_RULES).getByText('Ticked', { exact: true })).toBeVisible();
			await expect(dialog.getByText(NEW_RSVP_RULES)).toHaveCount(0);
			await expectNoAxeViolations(dialog, 'the answers of an RSVP');
			await shot(page, testInfo, '71-staff-rsvp-answers');
			await page.keyboard.press('Escape');
			await expect(dialog).toBeHidden();

			// The register entry of the day membership.
			await open(page, registerPath(org.slug, 'day'));
			const sheet = await openPersonSheet(page, buyerName);
			const button = sheet.getByTestId('person-period-answers');
			await expect(button).toHaveCount(1);
			await expect(button).toHaveAccessibleName(/^Checkbox answers of Day member boxes, /);
			await shot(page, testInfo, '72-staff-register-sheet');
			await button.click();
			await expect(dialog).toBeVisible();
			await expectTicketTexts(dialog);
			await expectNoSidewaysScroll(page, dialog);
			await expectNoAxeViolations(dialog, 'the answers of a register entry');
			await shot(
				page,
				testInfo,
				'73-staff-register-answers',
				dialog.getByTestId('stored-answers-scroll')
			);
			// Escape closes the answers only, and the focus goes back into the sheet.
			await page.keyboard.press('Escape');
			await expect(dialog).toBeHidden();
			await expect(sheet).toBeVisible();
			await expect(button).toBeFocused();
		} finally {
			await context.close();
		}
	});
});
