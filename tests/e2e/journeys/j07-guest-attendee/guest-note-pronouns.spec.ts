import type { Page } from '@playwright/test';
import { test, expect } from '../../support/fixtures';
import {
	createTicketedEvent,
	createTicketTier,
	createVerifiedUser,
	deleteDefaultTier,
	uniqueEmail,
	uniqueName
} from '../../support/factories';
import {
	CheckoutSheetPage,
	createCheckboxEvent,
	expectNoAxeViolations,
	trackCheckoutRequests,
	trackRsvpRequests
} from '../../support/checkboxes';
import { extractLink, waitForEmail } from '../../support/mailpit';
import { gotoHydrated, waitForClientAuth } from '../../support/navigation';
import { authenticateContext } from '../../support/session';
import {
	completeStripeCheckout,
	expectWebhookEffect,
	requireStripeWebhooks
} from '../../support/stripe';

// J7 (#1637): the note for the organizers and the pronouns of a guest, in the
// ticket checkout and in the RSVP. The organizer sees both. The paid test needs
// `stripe listen`; the others use free tiers. Each test has its own event.

const NOTE_LABEL = /Note for the organizers/;
const PRONOUNS_LABEL = /^Pronouns/;
const NOTES_EVENT = { can_attend_without_login: true, accept_rsvp_notes: true };
const FREE_TIER = { payment_method: 'free', price: '0.00' };

/** Follow the emailed link; the confirm POST has no retry of its own. */
async function confirmByEmail(
	page: Page,
	email: string,
	subject: string,
	heading: string
): Promise<void> {
	const message = await waitForEmail({ to: email, subject });
	await page.goto(extractLink(message, /confirm-action\?token=/));
	await expect(async () => {
		const retry = page.getByRole('button', { name: 'Try Again' });
		if (await retry.isVisible()) await retry.click();
		await expect(page.getByRole('heading', { name: heading })).toBeVisible({ timeout: 10_000 });
	}).toPass({ timeout: 45_000 });
}

test.describe('J7 guest note and pronouns @p1', () => {
	test('the organizer sees both on the tickets, at 360 px and on a desktop', async ({
		page,
		asOwner
	}) => {
		test.setTimeout(150_000);
		const { event, tier } = await createCheckboxEvent({
			event: { ...NOTES_EVENT, require_ticket_names: true },
			tier: FREE_TIER
		});
		const email = uniqueEmail('NoteGuest');
		const note = uniqueName('No nuts');

		await page.setViewportSize({ width: 360, height: 740 });
		await gotoHydrated(page, event.path);
		const requests = await trackCheckoutRequests(page);
		const sheet = new CheckoutSheetPage(page);
		await sheet.openFromCart(tier.name, 2);
		await expect(async () => {
			await sheet.dialog.getByLabel('Email address').fill(email);
			await sheet.dialog.getByLabel('First name').fill('Robin');
			await sheet.dialog.getByLabel('Last name').fill('Example');
			await expect(sheet.dialog.getByLabel('Email address')).toHaveValue(email, {
				timeout: 2_000
			});
		}).toPass({ timeout: 30_000 });
		// The guest's own name goes on the first ticket: it gets the pronouns.
		await expect(sheet.dialog.getByLabel('Name for ticket 1')).toHaveValue('Robin Example');
		await sheet.dialog.getByLabel('Name for ticket 2').fill('Sam Sample');

		const pronouns = sheet.dialog.getByLabel(PRONOUNS_LABEL);
		await pronouns.selectOption({ label: 'Custom...' });
		await expect(pronouns).toBeFocused();
		await page.keyboard.type('xe or they');
		const noteField = sheet.dialog.getByLabel(NOTE_LABEL);
		await expect(noteField).toHaveAttribute('maxlength', '200');
		await noteField.fill(note);
		await expect(sheet.dialog.getByText(`${note.length}/200`)).toBeVisible();

		await expectNoAxeViolations(sheet.dialog, 'the guest checkout sheet with a note');
		const overflow = await sheet.body.evaluate((el) => el.scrollWidth - el.clientWidth);
		expect(overflow, 'horizontal overflow of the sheet').toBeLessThanOrEqual(0);

		await sheet.confirm('Claim');
		await expect(page.getByRole('dialog', { name: 'Check your email!' })).toBeVisible({
			timeout: 20_000
		});
		expect(requests).toHaveLength(1);
		expect(requests[0]).toMatchObject({ note, pronouns: 'xe or they' });
		await confirmByEmail(page, email, 'Confirm your ticket for', 'Ticket Confirmed!');

		const ticketsPath = `/org/${event.orgSlug}/admin/events/${event.id}/tickets`;
		for (const viewport of [
			{ width: 360, height: 740 },
			{ width: 1440, height: 900 }
		]) {
			await asOwner.setViewportSize(viewport);
			await gotoHydrated(asOwner, ticketsPath);
			await waitForClientAuth(asOwner);
			// One note per purchase, saved on each of its tickets. The pronouns
			// belong to the guest only, not to the other person.
			await expect(asOwner.getByText(note).filter({ visible: true })).toHaveCount(2, {
				timeout: 15_000
			});
			await expect(asOwner.getByText('(xe or they)').filter({ visible: true })).toHaveCount(1);
			const wide = await asOwner.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);
			expect(wide, `horizontal overflow at ${viewport.width} px`).toBeLessThanOrEqual(0);
		}
	});

	test('a paid ticket of an email-only guest keeps both after the payment', async ({
		page,
		asOwner
	}) => {
		test.setTimeout(300_000);
		requireStripeWebhooks();
		const event = await createTicketedEvent({
			freeTier: false,
			event: { ...NOTES_EVENT, require_ticket_names: false }
		});
		await deleteDefaultTier(event.id);
		const tier = await createTicketTier(event.id, { name: 'Paid Note Entry' });
		const email = uniqueEmail('PaidNote');
		const note = uniqueName('Wheelchair space');

		await gotoHydrated(page, event.path);
		const sheet = new CheckoutSheetPage(page);
		await sheet.openFromCart(tier.name);
		await expect(async () => {
			if (page.url().includes('checkout.stripe.com')) return;
			await sheet.dialog.getByLabel('Email address').fill(email);
			await sheet.dialog.getByLabel(PRONOUNS_LABEL).selectOption('she/they');
			await sheet.dialog.getByLabel(NOTE_LABEL).fill(note);
			await expect(sheet.dialog.getByLabel('Email address')).toHaveValue(email, {
				timeout: 2_000
			});
			await sheet.confirm('Pay Now');
			await page.waitForURL(/checkout\.stripe\.com/, { timeout: 15_000 });
		}).toPass({ timeout: 90_000 });
		await completeStripeCheckout(page);
		await expect(page).toHaveURL(/localhost:5173/, { timeout: 20_000 });

		// The ticket exists before the payment, so read only the active tickets.
		await expectWebhookEffect(
			'the paid guest ticket with a note to become active',
			async () => {
				await gotoHydrated(
					asOwner,
					`/org/${event.orgSlug}/admin/events/${event.id}/tickets?status=active`
				);
				await expect(asOwner.getByText(note).filter({ visible: true })).toBeVisible({
					timeout: 5_000
				});
			},
			{ timeout: 90_000 }
		);
		await expect(asOwner.getByText('(she/they)').filter({ visible: true })).toBeVisible();
	});

	test('a signed-in buyer gets the sheet for the note, without pronouns', async ({
		browser,
		asOwner
	}) => {
		test.setTimeout(120_000);
		const [{ event, tier }, buyer] = await Promise.all([
			createCheckboxEvent({
				event: { accept_rsvp_notes: true, require_ticket_names: false },
				tier: FREE_TIER
			}),
			createVerifiedUser('NoteBuyer')
		]);
		const note = uniqueName('Late arrival');

		const context = await browser.newContext();
		await authenticateContext(context, buyer);
		const page = await context.newPage();
		await gotoHydrated(page, event.path);
		await waitForClientAuth(page);
		const sheet = new CheckoutSheetPage(page);
		await sheet.openFromCart(tier.name);
		await expect(sheet.dialog.getByLabel(PRONOUNS_LABEL)).toHaveCount(0);
		await sheet.dialog.getByLabel(NOTE_LABEL).fill(note);
		await sheet.confirm('Claim');
		await expect(sheet.dialog).toBeHidden({ timeout: 20_000 });
		await context.close();

		await gotoHydrated(asOwner, `/org/${event.orgSlug}/admin/events/${event.id}/tickets`);
		await waitForClientAuth(asOwner);
		await expect(asOwner.getByText(note).filter({ visible: true })).toBeVisible({
			timeout: 15_000
		});
	});

	test('the organizer sees both on a guest RSVP', async ({ page, asOwner }) => {
		test.setTimeout(120_000);
		const event = await createTicketedEvent({
			freeTier: false,
			event: { ...NOTES_EVENT, requires_ticket: false }
		});
		const email = uniqueEmail('NoteRsvp');
		const note = uniqueName('Bringing cake');

		await gotoHydrated(page, event.path);
		const requests = await trackRsvpRequests(page);
		await page.getByRole('button', { name: 'Submit RSVP' }).click();
		const dialog = page.getByRole('dialog', { name: 'RSVP without an account' });
		await expect(dialog).toBeVisible();
		await expect(async () => {
			await dialog.getByLabel('Email address').fill(email);
			await dialog.getByLabel('First name').fill('Robin');
			await dialog.getByLabel('Last name').fill('Example');
			await expect(dialog.getByLabel('Email address')).toHaveValue(email, { timeout: 2_000 });
		}).toPass({ timeout: 30_000 });
		await dialog.getByLabel(PRONOUNS_LABEL).selectOption('they/them');
		await expect(dialog.getByLabel(NOTE_LABEL)).toHaveAttribute('maxlength', '500');
		await dialog.getByLabel(NOTE_LABEL).fill(note);
		await expectNoAxeViolations(dialog, 'the guest RSVP dialog');
		await dialog.getByRole('button', { name: 'Submit RSVP' }).click();
		await expect(dialog.getByText('Check your email!')).toBeVisible({ timeout: 20_000 });
		expect(requests).toHaveLength(1);
		expect(requests[0].body).toMatchObject({ note, pronouns: 'they/them' });
		await confirmByEmail(page, email, 'Confirm your RSVP to', 'RSVP Confirmed!');

		await gotoHydrated(asOwner, `/org/${event.orgSlug}/admin/events/${event.id}/attendees`);
		await waitForClientAuth(asOwner);
		await expect(asOwner.getByText(note).filter({ visible: true })).toBeVisible({
			timeout: 15_000
		});
		await expect(asOwner.getByText('(they/them)').filter({ visible: true })).toBeVisible();
	});

	test('the editor of a ticketed event saves the setting', async ({ asOwner }) => {
		const { event } = await createCheckboxEvent({ tier: FREE_TIER });
		const editPath = `/org/${event.orgSlug}/admin/events/${event.id}/edit`;
		const toggle = asOwner.getByLabel('Accept a note with RSVPs');
		await gotoHydrated(asOwner, editPath);
		await waitForClientAuth(asOwner);
		await expect(toggle).not.toBeChecked();
		await toggle.check();
		await asOwner.getByRole('button', { name: 'Save', exact: true }).first().click();
		await expect(asOwner.getByText('Event updated successfully!')).toBeVisible({
			timeout: 20_000
		});
		await gotoHydrated(asOwner, editPath);
		await waitForClientAuth(asOwner);
		await expect(toggle).toBeChecked({ timeout: 15_000 });
	});
});
