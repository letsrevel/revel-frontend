import type { Browser } from '@playwright/test';
import { test, expect } from '../../support/fixtures';
import { createVerifiedUser } from '../../support/factories';
import {
	addToCartAndBuy,
	CHANGED_NOTICE,
	CheckboxGroup,
	CheckoutSheetPage,
	createCheckboxEvent,
	EVENT_LEGEND,
	expectNoAxeViolations,
	LONG_TEXT_LABEL,
	tierLegend,
	trackCheckoutRequests,
	updateEventCheckboxes,
	updateTierCheckboxes
} from '../../support/checkboxes';
import { authenticateContext } from '../../support/session';
import { gotoHydrated, waitForClientAuth } from '../../support/navigation';
import { shot } from '../../support/screenshots';

// J34 (#1610), journeys (b), (e), (f) and (i): a buyer with an account answers
// the checkboxes in the checkout sheet. Offline tiers, so no Stripe.

test.use({ screenshot: 'only-on-failure', trace: 'retain-on-failure' });

const HOUSE_RULES = 'I accept the house rules.';
const PHOTOS = 'You may take photos of me at the event.';
const AGE = 'I am at least 18 years old.';
const NEWS = 'Send me news about the next event.';

async function openBuyerPage(browser: Browser, path: string) {
	const buyer = await createVerifiedUser('Checkboxes');
	const context = await browser.newContext();
	await authenticateContext(context, buyer);
	const page = await context.newPage();
	await gotoHydrated(page, path);
	await waitForClientAuth(page);
	return { context, page };
}

const TWO_AND_TWO = {
	eventBoxes: [
		{ text: HOUSE_RULES, required: true },
		{ text: PHOTOS, required: false }
	],
	tierBoxes: [
		{ text: AGE, required: true },
		{ text: NEWS, required: false }
	]
};

test.describe('J34 account checkout with checkboxes @p1', () => {
	test('unticked at the start, a missing required box is marked, then success', async ({
		browser
	}, testInfo) => {
		const { event, tier, eventBoxes, tierBoxes } = await createCheckboxEvent(TWO_AND_TWO);
		const { context, page } = await openBuyerPage(browser, event.path);
		const requests = await trackCheckoutRequests(page);
		const sheet = new CheckoutSheetPage(page);
		const forEvent = new CheckboxGroup(sheet.dialog, EVENT_LEGEND);
		const forTier = new CheckboxGroup(sheet.dialog, tierLegend(tier.name));

		await sheet.openFromCart(tier.name);
		await forEvent.expectUnticked(2);
		await forTier.expectUnticked(2);
		await expectNoAxeViolations(sheet.dialog, 'the checkout sheet');
		await shot(page, testInfo, '10-account-sheet-unticked', sheet.body);

		await sheet.confirm('Reserve');
		await forTier.expectMissing(AGE);
		await forEvent.expectMissing(HOUSE_RULES);
		await forTier.expectNoError(NEWS);
		await forEvent.expectNoError(PHOTOS);
		// The tier's boxes come first in the sheet.
		await expect(forTier.box(AGE)).toBeFocused();
		expect(requests).toHaveLength(0);
		await expectNoAxeViolations(sheet.dialog, 'the checkout sheet with errors');
		await shot(page, testInfo, '11-account-sheet-missing', sheet.body);

		await forTier.tick(AGE);
		await forTier.expectNoError(AGE);
		await sheet.confirm('Reserve');
		await expect(forEvent.box(HOUSE_RULES)).toBeFocused();
		expect(requests).toHaveLength(0);

		await forEvent.tick(HOUSE_RULES);
		await shot(page, testInfo, '12-account-sheet-ticked', sheet.body);
		await sheet.confirm('Reserve');

		const ticket = page.getByRole('dialog', { name: 'Your Ticket', exact: true });
		await expect(ticket).toBeVisible({ timeout: 15_000 });
		await expect(sheet.dialog).toBeHidden();
		await shot(page, testInfo, '13-account-success');

		expect(requests).toHaveLength(1);
		expect(requests[0].checkboxes).toEqual([
			{ id: eventBoxes[0].id, accepted: true },
			{ id: eventBoxes[1].id, accepted: false }
		]);
		expect(requests[0].items).toHaveLength(1);
		expect(requests[0].items[0].tier_id).toBe(tier.id);
		expect(requests[0].items[0].checkboxes).toEqual([
			{ id: tierBoxes[0].id, accepted: true },
			{ id: tierBoxes[1].id, accepted: false }
		]);
		await context.close();
	});

	test('a text that changes during checkout is shown again, unticked, cart kept', async ({
		browser
	}, testInfo) => {
		const { event, tier } = await createCheckboxEvent({
			...TWO_AND_TWO,
			event: { require_ticket_names: true }
		});
		const { context, page } = await openBuyerPage(browser, event.path);
		const requests = await trackCheckoutRequests(page);
		const sheet = new CheckoutSheetPage(page);
		const forEvent = new CheckboxGroup(sheet.dialog, EVENT_LEGEND);
		const forTier = new CheckboxGroup(sheet.dialog, tierLegend(tier.name));
		const firstName = sheet.dialog.getByLabel('Name for ticket 1');
		const secondName = sheet.dialog.getByLabel('Name for ticket 2');

		await sheet.openFromCart(tier.name, 2);
		await firstName.fill('Robin Example');
		await secondName.fill('Kim Sample');
		await forTier.tick(AGE);
		await forEvent.tick(HOUSE_RULES);
		await forEvent.tick(PHOTOS);
		await shot(page, testInfo, '40-change-sheet-before', sheet.body);

		const newAge = 'I am at least 21 years old.';
		const changed = await updateTierCheckboxes(event.id, tier.id, [
			{ text: newAge, required: true },
			{ text: NEWS, required: false }
		]);
		const newHouse = 'I accept the new house rules.';
		const changedEvent = await updateEventCheckboxes(event.id, [
			{ text: newHouse, required: true },
			{ text: PHOTOS, required: false }
		]);

		const refusal = page.waitForResponse(
			(response) =>
				response.request().method() === 'POST' &&
				new URL(response.url()).pathname === `/api/events/${event.id}/checkout`
		);
		await sheet.confirm('Reserve');
		const response = await refusal;
		expect(response.status(), 'the backend must check the answers (be#2071)').toBe(409);
		expect(await response.json()).toMatchObject({ code: 'checkbox_changed' });

		await expect(sheet.notice(CHANGED_NOTICE)).toBeVisible();
		await expect(forTier.box(newAge)).toBeVisible();
		await expect(forTier.box(AGE)).toHaveCount(0);
		await expect(forEvent.box(newHouse)).toBeVisible();
		await expect(forEvent.box(HOUSE_RULES)).toHaveCount(0);
		await forTier.expectUnticked(2);
		await forEvent.expectUnticked(2);
		await expect(firstName).toHaveValue('Robin Example');
		await expect(secondName).toHaveValue('Kim Sample');
		await expectNoAxeViolations(sheet.dialog, 'the checkout sheet after a change');
		await shot(page, testInfo, '41-change-sheet-reloaded', sheet.body);

		await forTier.tick(newAge);
		await forEvent.tick(newHouse);
		await shot(page, testInfo, '42-change-sheet-ticked-again', sheet.body);
		await sheet.confirm('Reserve');

		const ticket = page.getByRole('dialog', { name: 'Your Ticket', exact: true });
		await expect(ticket).toBeVisible({ timeout: 15_000 });
		await expect(ticket.getByText('2 pending payment')).toBeVisible();
		await shot(page, testInfo, '43-change-success');

		expect(requests).toHaveLength(2);
		expect(requests[1].checkboxes).toEqual([
			{ id: changedEvent[0].id, accepted: true },
			{ id: changedEvent[1].id, accepted: false }
		]);
		expect(requests[1].items[0].checkboxes).toEqual([
			{ id: changed[0].id, accepted: true },
			{ id: changed[1].id, accepted: false }
		]);
		await context.close();
	});

	test('a link in a text opens a new tab and does not tick', async ({ browser }, testInfo) => {
		const short = 'I have read the [privacy notice](http://localhost:5173/legal/privacy).';
		const long = [
			'## Rules of the house',
			'Please read these points before you come.',
			'- Arrive before the doors close.\n- Keep the exits free.\n- Follow the team.',
			'The full text is in the [terms](http://localhost:5173/legal/terms).'
		].join('\n\n');
		const { event, tier } = await createCheckboxEvent({
			eventBoxes: [{ text: short, required: true }],
			tierBoxes: [{ text: long, required: true }]
		});
		const { context, page } = await openBuyerPage(browser, event.path);
		const sheet = new CheckoutSheetPage(page);
		const forEvent = new CheckboxGroup(sheet.dialog, EVENT_LEGEND);
		const forTier = new CheckboxGroup(sheet.dialog, tierLegend(tier.name));
		const shortName = 'I have read the privacy notice.';

		await sheet.openFromCart(tier.name);
		await expect(forEvent.newTabNotice).toBeVisible();
		await expect(forTier.newTabNotice).toBeVisible();
		await shot(page, testInfo, '50-link-sheet', sheet.body);

		async function expectNewTab(activate: () => Promise<void>, path: RegExp): Promise<void> {
			const opened = context.waitForEvent('page');
			await activate();
			const tab = await opened;
			await expect(tab).toHaveURL(path);
			expect(await tab.evaluate(() => window.opener === null)).toBe(true);
			await tab.close();
			await page.bringToFront();
			await expect(sheet.dialog).toBeVisible();
			await forEvent.expectUnticked(1);
			await forTier.expectUnticked(1);
		}

		const privacy = forEvent.link('privacy notice');
		const terms = forTier.link('terms');
		await expectNewTab(() => privacy.click(), /\/legal\/privacy$/);
		await shot(page, testInfo, '51-link-short-after-click', sheet.body);
		await expectNewTab(() => terms.click(), /\/legal\/terms$/);
		await shot(page, testInfo, '52-link-long-after-click', sheet.body);
		await expect(forTier.box(LONG_TEXT_LABEL)).not.toBeChecked();

		await privacy.focus();
		await expectNewTab(() => page.keyboard.press('Enter'), /\/legal\/privacy$/);
		await terms.focus();
		await expectNewTab(() => page.keyboard.press('Enter'), /\/legal\/terms$/);
		await expect(forEvent.box(shortName)).not.toBeChecked();
		await shot(page, testInfo, '53-link-after-keyboard', sheet.body);
		await context.close();
	});

	test('no boxes: a direct buy without the sheet and no checkboxes key', async ({
		browser
	}, testInfo) => {
		const { event, tier } = await createCheckboxEvent({});
		const { context, page } = await openBuyerPage(browser, event.path);
		const requests = await trackCheckoutRequests(page);
		const sheet = new CheckoutSheetPage(page);
		await expect(page.getByRole('group', { name: `Quantity for ${tier.name}` })).toBeVisible();
		await shot(page, testInfo, '80-no-boxes-event-page');

		await addToCartAndBuy(page, tier.name);

		const ticket = page.getByRole('dialog', { name: 'Your Ticket', exact: true });
		await expect(ticket).toBeVisible({ timeout: 15_000 });
		await expect(sheet.dialog).toBeHidden();
		await shot(page, testInfo, '81-no-boxes-success');
		expect(requests).toHaveLength(1);
		expect(requests[0]).not.toHaveProperty('checkboxes');
		expect(requests[0].items[0]).not.toHaveProperty('checkboxes');
		await context.close();
	});

	test('no boxes: the sheet for ticket names has no checkbox group', async ({
		browser
	}, testInfo) => {
		const { event, tier } = await createCheckboxEvent({ event: { require_ticket_names: true } });
		const { context, page } = await openBuyerPage(browser, event.path);
		const requests = await trackCheckoutRequests(page);
		const sheet = new CheckoutSheetPage(page);

		await sheet.openFromCart(tier.name);
		await expect(sheet.dialog.getByLabel('Name for ticket 1')).toBeVisible();
		await expect(sheet.dialog.getByRole('group', { name: EVENT_LEGEND })).toHaveCount(0);
		await expect(sheet.dialog.getByRole('group', { name: tierLegend(tier.name) })).toHaveCount(0);
		await expect(sheet.dialog.getByRole('checkbox')).toHaveCount(0);
		await shot(page, testInfo, '82-no-boxes-sheet', sheet.body);

		await sheet.dialog.getByLabel('Name for ticket 1').fill('Robin Example');
		await sheet.confirm('Reserve');
		await expect(page.getByRole('dialog', { name: 'Your Ticket', exact: true })).toBeVisible({
			timeout: 15_000
		});
		expect(requests).toHaveLength(1);
		expect(requests[0]).not.toHaveProperty('checkboxes');
		expect(requests[0].items[0]).not.toHaveProperty('checkboxes');
		await context.close();
	});
});
