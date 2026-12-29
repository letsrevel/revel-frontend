import { test, expect } from '../../support/fixtures';
import { uniqueEmail } from '../../support/factories';
import {
	CheckboxGroup,
	CheckoutSheetPage,
	createCheckboxEvent,
	EVENT_LEGEND,
	expectNoAxeViolations,
	LONG_TEXT_LABEL,
	tierLegend,
	trackCheckoutRequests
} from '../../support/checkboxes';
import { extractLink, waitForEmail } from '../../support/mailpit';
import { gotoHydrated } from '../../support/navigation';
import { shot } from '../../support/screenshots';

// J34 (#1610), journey (c): a guest answers the checkboxes, then confirms by
// email. A free tier, so the confirmed ticket needs no payment.

test.use({ screenshot: 'only-on-failure', trace: 'retain-on-failure' });

const HOUSE_RULES = 'I accept the house rules.';
const PHOTOS = 'You may take photos of me at the event.';
const AGE = 'I am at least 18 years old.';

const GUEST_EVENT = { can_attend_without_login: true };
const FREE_TIER = { payment_method: 'free', price: '0.00' };

test.describe('J34 guest checkout with checkboxes @p1', () => {
	test('answers go with the checkout and the emailed link confirms the ticket', async ({
		page
	}, testInfo) => {
		test.setTimeout(150_000);
		const { event, tier, eventBoxes, tierBoxes } = await createCheckboxEvent({
			eventBoxes: [
				{ text: HOUSE_RULES, required: true },
				{ text: PHOTOS, required: false }
			],
			tierBoxes: [{ text: AGE, required: true }],
			event: { ...GUEST_EVENT, require_ticket_names: true },
			tier: FREE_TIER
		});
		const email = uniqueEmail('CheckboxGuest');
		await gotoHydrated(page, event.path);
		const requests = await trackCheckoutRequests(page);
		const sheet = new CheckoutSheetPage(page);
		const forEvent = new CheckboxGroup(sheet.dialog, EVENT_LEGEND);
		const forTier = new CheckboxGroup(sheet.dialog, tierLegend(tier.name));

		await sheet.openFromCart(tier.name);
		await forEvent.expectUnticked(2);
		await forTier.expectUnticked(1);
		await expect(async () => {
			await sheet.dialog.getByLabel('Email address').fill(email);
			await sheet.dialog.getByLabel('First name').fill('Robin');
			await sheet.dialog.getByLabel('Last name').fill('Example');
			await sheet.dialog.getByLabel('Name for ticket 1').fill('Robin Example');
			await expect(sheet.dialog.getByLabel('Email address')).toHaveValue(email, {
				timeout: 2_000
			});
			await expect(sheet.button('Claim')).toBeEnabled({ timeout: 5_000 });
		}).toPass({ timeout: 30_000 });
		await shot(page, testInfo, '20-guest-sheet-unticked', sheet.body);

		await sheet.confirm('Claim');
		await forTier.expectMissing(AGE);
		await forEvent.expectMissing(HOUSE_RULES);
		await expect(forTier.box(AGE)).toBeFocused();
		expect(requests).toHaveLength(0);
		await expectNoAxeViolations(sheet.dialog, 'the guest checkout sheet with errors');
		await shot(page, testInfo, '21-guest-sheet-missing', sheet.body);

		await forTier.tick(AGE);
		await forEvent.tick(HOUSE_RULES);
		await shot(page, testInfo, '22-guest-sheet-ticked', sheet.body);
		await sheet.confirm('Claim');

		const inbox = page.getByRole('dialog', { name: 'Check your email!' });
		await expect(inbox).toBeVisible({ timeout: 20_000 });
		await shot(page, testInfo, '23-guest-check-email');
		expect(requests).toHaveLength(1);
		expect(requests[0].checkboxes).toEqual([
			{ id: eventBoxes[0].id, accepted: true },
			{ id: eventBoxes[1].id, accepted: false }
		]);
		expect(requests[0].items[0].checkboxes).toEqual([{ id: tierBoxes[0].id, accepted: true }]);

		const message = await waitForEmail({ to: email, subject: 'Confirm your ticket for' });
		expect(message.Subject).toContain(event.name);
		await page.goto(extractLink(message, /confirm-action\?token=/));
		// The confirm POST has no retry of its own: use the page's Try Again.
		await expect(async () => {
			const retry = page.getByRole('button', { name: 'Try Again' });
			if (await retry.isVisible()) await retry.click();
			await expect(page.getByRole('heading', { name: 'Ticket Confirmed!' })).toBeVisible({
				timeout: 10_000
			});
		}).toPass({ timeout: 45_000 });
		await expect(page.getByText('1 ticket confirmed')).toBeVisible();
		await shot(page, testInfo, '24-guest-confirmed');
	});

	test('a long text is readable at 320 px in a focusable scroll box', async ({
		page
	}, testInfo) => {
		const sentence = 'Please arrive on time, respect other people and follow the team. ';
		const long = [
			'## Rules of the house',
			sentence.repeat(4).trim(),
			'- Keep the exits free.\n- Leave large bags at the desk.\n- Ask the team for help.',
			sentence.repeat(3).trim(),
			'The end of the rules.'
		].join('\n\n');
		expect(long.length).toBeGreaterThan(300);
		const { event, tier } = await createCheckboxEvent({
			tierBoxes: [{ text: long, required: true }],
			event: GUEST_EVENT,
			tier: FREE_TIER
		});
		await page.setViewportSize({ width: 320, height: 640 });
		await gotoHydrated(page, event.path);
		const sheet = new CheckoutSheetPage(page);
		const forTier = new CheckboxGroup(sheet.dialog, tierLegend(tier.name));

		await sheet.openFromCart(tier.name);
		const region = forTier.locator.getByRole('region', { name: 'Text of checkbox 1' });
		await region.scrollIntoViewIfNeeded();
		await expect(region).toContainText('The end of the rules.');
		await region.focus();
		await expect(region).toBeFocused();
		expect(await region.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
		await shot(page, testInfo, '25-guest-long-text-320', sheet.body);

		for (const [name, locator] of [
			['page', page.locator('html')],
			['dialog', sheet.dialog],
			['sheet body', sheet.body],
			['text box', region]
		] as const) {
			const overflow = await locator.evaluate((el) => el.scrollWidth - el.clientWidth);
			expect(overflow, `horizontal overflow of the ${name}`).toBeLessThanOrEqual(0);
		}

		await forTier.tick(LONG_TEXT_LABEL);
		await expectNoAxeViolations(sheet.dialog, 'the sheet with a long text');
		await shot(page, testInfo, '26-guest-long-text-ticked', sheet.body);
	});
});
