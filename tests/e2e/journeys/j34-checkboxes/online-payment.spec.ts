import type { Browser, Page } from '@playwright/test';
import { test, expect } from '../../support/fixtures';
import { createVerifiedUser } from '../../support/factories';
import {
	type Box,
	CheckboxGroup,
	CheckoutSheetPage,
	createCheckboxEvent,
	EVENT_LEGEND,
	expectStoredAnswers,
	heldTickets,
	tierLegend,
	tierSold,
	trackCheckoutRequests
} from '../../support/checkboxes';
import { authenticateContext } from '../../support/session';
import { gotoHydrated, waitForClientAuth } from '../../support/navigation';
import { shot } from '../../support/screenshots';
import {
	completeStripeCheckout,
	expectWebhookEffect,
	requireStripeWebhooks
} from '../../support/stripe';

// J34 (#1610), journey (j): an online card payment (Stripe test mode) that the
// buyer leaves and comes back to. A held reservation keeps its checkbox answers.
// The tier allows one ticket for each person, so a second place is visible at once.
// The last test has no limit: with one, the pending ticket uses it up, and the page
// closes the sheet and offers "Resume Payment" instead.
// No picture of a Stripe page or of card fields.

test.use({ screenshot: 'only-on-failure', trace: 'retain-on-failure' });

const HOUSE_RULES = 'I accept the house rules.';
const AGE = 'I am at least 18 years old.';
const NEWS_TEXT = 'Send me news as the [privacy notice](http://localhost:5173/legal/privacy) says.';
const NEWS = 'Send me news as the privacy notice says.';
const LOCKED = 'These answers belong to your reservation and cannot be changed.';

async function arrange(browser: Browser, ticketLimit: number | null = 1) {
	const [arranged, buyer] = await Promise.all([
		createCheckboxEvent({
			eventBoxes: [{ text: HOUSE_RULES, required: true }],
			tierBoxes: [
				{ text: AGE, required: true },
				{ text: NEWS_TEXT, required: false }
			],
			tier: { payment_method: 'online', max_tickets_per_user: ticketLimit }
		}),
		createVerifiedUser('CheckboxPayer')
	]);
	const context = await browser.newContext();
	await authenticateContext(context, buyer);
	const page = await context.newPage();
	await openEvent(page, arranged.event.path);
	const sheet = new CheckoutSheetPage(page);
	return {
		...arranged,
		buyer,
		context,
		page,
		sheet,
		forEvent: new CheckboxGroup(sheet.dialog, EVENT_LEGEND),
		forTier: new CheckboxGroup(sheet.dialog, tierLegend(arranged.tier.name)),
		requests: await trackCheckoutRequests(page)
	};
}

async function openEvent(page: Page, path: string): Promise<void> {
	await gotoHydrated(page, path);
	await waitForClientAuth(page);
}

/** Tick the required boxes and leave for Stripe. */
async function payNow(sheet: CheckoutSheetPage, page: Page): Promise<void> {
	await sheet.confirm('Pay Now');
	await page.waitForURL(/checkout\.stripe\.com/, { timeout: 30_000 });
}

/** The page shows this in the sidebar and on the ticket card. */
function resumeButton(page: Page) {
	return page
		.getByRole('button', { name: 'Resume Payment', exact: true })
		.filter({ visible: true })
		.first();
}

/** After the payment: one active ticket and one taken place. Needs the webhook. */
async function expectOneValidTicket(
	eventId: string,
	tierId: string,
	email: string
): Promise<string> {
	await expectWebhookEffect(
		'the ticket of a checkbox checkout to become active',
		async () => {
			const tickets = await heldTickets(eventId, email);
			expect(tickets.map((ticket) => ticket.status)).toEqual(['active']);
		},
		{ timeout: 90_000 }
	);
	expect(await tierSold(eventId, tierId), 'no second place is held').toBe(1);
	const [ticket] = await heldTickets(eventId, email);
	return ticket.id;
}

/** The ticket holds the event box, the age box and the news box with these ticks. */
async function expectTicketAnswers(
	eventId: string,
	ticketId: string,
	boxes: { eventBoxes: Box[]; tierBoxes: Box[] },
	news: boolean
): Promise<void> {
	await expectStoredAnswers(eventId, ticketId, [
		{ text: boxes.eventBoxes[0].text, accepted: true },
		{ text: boxes.tierBoxes[0].text, accepted: true },
		{ text: boxes.tierBoxes[1].text, accepted: news }
	]);
}

test.describe('J34 online payment with checkboxes @p1', () => {
	test.skip(({ isMobile }) => isMobile, 'Stripe journey of #1610 runs on desktop only');

	test.beforeEach(() => {
		// Stripe's hosted page and the webhook do not fit the default budget.
		test.setTimeout(300_000);
		requireStripeWebhooks();
	});

	test('back from Stripe, cancel, and buy again with another optional tick', async ({
		browser
	}, testInfo) => {
		const { event, tier, eventBoxes, tierBoxes, buyer, context, page, sheet, ...rest } =
			await arrange(browser);
		const { forEvent, forTier, requests } = rest;
		const answers = (news: boolean) => ({
			event: [{ id: eventBoxes[0].id, accepted: true }],
			tier: [
				{ id: tierBoxes[0].id, accepted: true },
				{ id: tierBoxes[1].id, accepted: news }
			]
		});

		await sheet.openFromCart(tier.name);
		await forEvent.tick(HOUSE_RULES);
		await forTier.tick(AGE);
		await expect(forTier.box(NEWS)).not.toBeChecked();
		await shot(page, testInfo, '90-online-optional-unticked', sheet.body);
		await payNow(sheet, page);
		expect(requests).toHaveLength(1);
		expect(requests[0].checkboxes).toEqual(answers(false).event);
		expect(requests[0].items[0].checkboxes).toEqual(answers(false).tier);

		// An active route turns the HTTP cache off. A buyer's browser has it on, and
		// then the back step shows the document from before the purchase.
		await page.unrouteAll();
		let checkouts = 0;
		page.on('request', (request) => {
			if (request.method() === 'POST' && request.url().endsWith('/checkout')) checkouts += 1;
		});
		const statusRequest = page.waitForRequest(/\/api\/events\/[^/]+\/my-status$/, {
			timeout: 60_000
		});
		await expect(async () => {
			if (!page.url().includes('localhost:5173')) await page.goBack({ timeout: 15_000 });
			await expect(page).toHaveURL(/localhost:5173/, { timeout: 5_000 });
		}).toPass({ timeout: 45_000 });
		await page.locator('body[data-hydrated="true"]').waitFor({ state: 'attached' });

		// Playwright starts Chromium without the back/forward cache, so this is a new
		// load of the cached document. It must show the pending ticket by itself:
		// no reload from here to the cancel. The cached page, where the sheet is still
		// open with locked boxes, is covered by cart-purchase-flow.checkboxes.svelte.test.ts.
		await statusRequest;
		await expect(resumeButton(page).first()).toBeVisible({ timeout: 20_000 });
		await shot(page, testInfo, '91-online-back-from-stripe');
		expect(checkouts, 'no checkout request after the back button').toBe(0);

		await page
			.getByRole('button', { name: 'View Ticket', exact: true })
			.filter({ visible: true })
			.first()
			.click();
		const ticket = page.getByRole('dialog', { name: 'Your Ticket', exact: true });
		await ticket.getByRole('button', { name: 'Cancel Reservation' }).click();
		await expect(ticket).toBeHidden({ timeout: 15_000 });
		await expect.poll(() => heldTickets(event.id, buyer.email)).toHaveLength(0);
		await expect.poll(() => tierSold(event.id, tier.id)).toBe(0);
		await expect(page.getByRole('group', { name: `Quantity for ${tier.name}` })).toBeVisible();
		await shot(page, testInfo, '92-online-cancelled');

		const again = await trackCheckoutRequests(page);
		await sheet.openFromCart(tier.name);
		await forEvent.expectUnticked(1);
		await forTier.expectUnticked(2);
		await forEvent.tick(HOUSE_RULES);
		await forTier.tick(AGE);
		await forTier.tick(NEWS);
		await shot(page, testInfo, '93-online-optional-ticked', sheet.body);
		await sheet.confirm('Pay Now');
		await completeStripeCheckout(page);

		expect(again).toHaveLength(1);
		expect(again[0].checkboxes).toEqual(answers(true).event);
		expect(again[0].items[0].checkboxes).toEqual(answers(true).tier);
		const ticketId = await expectOneValidTicket(event.id, tier.id, buyer.email);
		await expectTicketAnswers(event.id, ticketId, { eventBoxes, tierBoxes }, true);
		await openEvent(page, event.path);
		await shot(page, testInfo, '94-online-paid');
		await context.close();
	});

	test('"Resume Payment" pays the same reservation', async ({ browser }, testInfo) => {
		const { event, tier, eventBoxes, tierBoxes, buyer, context, page, sheet, ...rest } =
			await arrange(browser);
		const { forEvent, forTier, requests } = rest;

		await sheet.openFromCart(tier.name);
		await forEvent.tick(HOUSE_RULES);
		await forTier.tick(AGE);
		await payNow(sheet, page);

		await openEvent(page, event.path);
		await expect(resumeButton(page)).toBeVisible();
		await shot(page, testInfo, '95-online-resume-pending');
		await resumeButton(page).click();
		await completeStripeCheckout(page);

		const ticketId = await expectOneValidTicket(event.id, tier.id, buyer.email);
		expect(requests, 'one reserve request in total').toHaveLength(1);
		await expectTicketAnswers(event.id, ticketId, { eventBoxes, tierBoxes }, false);
		await openEvent(page, event.path);
		await shot(page, testInfo, '96-online-resume-paid');
		await context.close();
	});

	test('a failed payment step locks the boxes, and "Pay Now" tries again', async ({
		browser
	}, testInfo) => {
		const { event, tier, eventBoxes, tierBoxes, buyer, context, page, sheet, ...rest } =
			await arrange(browser, null);
		const { forEvent, forTier, requests } = rest;
		let sessionCalls = 0;
		await page.route('**/api/events/reservations/*/checkout-session', (route) => {
			sessionCalls += 1;
			return sessionCalls === 1 ? route.abort('failed') : route.continue();
		});

		await sheet.openFromCart(tier.name);
		await forEvent.tick(HOUSE_RULES);
		await forTier.tick(AGE);
		await sheet.confirm('Pay Now');

		await expect(
			sheet.dialog.getByRole('alert').filter({ hasText: 'the payment could not be started' }),
			'the sheet stays open and shows the error'
		).toBeVisible({ timeout: 20_000 });
		const locked = [
			{ group: forEvent, name: HOUSE_RULES, checked: true },
			{ group: forTier, name: AGE, checked: true },
			{ group: forTier, name: NEWS, checked: false }
		];
		for (const { group, name, checked } of locked) {
			const box = group.box(name);
			await expect(box).toHaveAttribute('aria-disabled', 'true');
			await expect(box).toHaveAccessibleDescription(new RegExp(LOCKED));
			await expect(box).toBeChecked({ checked });
			// Playwright does not click an aria-disabled box without `force`.
			await box.click({ force: true });
			await expect(box).toBeChecked({ checked });
			await box.focus();
			await expect(box).toBeFocused();
			await page.keyboard.press('Space');
			await expect(box).toBeChecked({ checked });
		}
		await expect(forEvent.locator.getByText(LOCKED)).toBeVisible();
		await expect(forTier.locator.getByText(LOCKED)).toBeVisible();
		await shot(page, testInfo, '97-online-locked-boxes', sheet.body);

		const opened = context.waitForEvent('page');
		await forTier.link('privacy notice').click();
		const tab = await opened;
		await expect(tab).toHaveURL(/\/legal\/privacy$/);
		await tab.close();
		await page.bringToFront();
		await expect(forTier.box(NEWS)).not.toBeChecked();

		await sheet.confirm('Pay Now');
		await completeStripeCheckout(page);
		const ticketId = await expectOneValidTicket(event.id, tier.id, buyer.email);
		expect(requests, 'no second reserve request').toHaveLength(1);
		expect(sessionCalls).toBe(2);
		await expectTicketAnswers(event.id, ticketId, { eventBoxes, tierBoxes }, false);
		await openEvent(page, event.path);
		await shot(page, testInfo, '98-online-locked-paid');
		await context.close();
	});
});
