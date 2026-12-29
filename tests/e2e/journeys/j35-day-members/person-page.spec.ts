import { test, expect } from '../../support/fixtures';
import { expectNoAxeViolations } from '../../support/checkboxes';
import {
	buyerTickets,
	BuyerTicketsPage,
	buyViaApi,
	CHECK_IN_SENTENCE,
	checkInViaApi,
	createBuyer,
	createDayMemberWorld,
	DayMemberCheckoutPage,
	dayRegister,
	DoorPage,
	HOUSE_RULES,
	newPerson,
	pageFor,
	PassPage,
	passCode,
	personInbox,
	readPass,
	refusal,
	ticketOf
} from '../../support/day-members';
import { gotoHydrated } from '../../support/navigation';
import { shot } from '../../support/screenshots';

// J35 (#1611), journey (f): the delete link asks once, then deletes. The old QR
// code is refused, and the buyer keeps the ticket without a person.

test.use({ screenshot: 'only-on-failure', trace: 'retain-on-failure' });

test.describe('J35 the person deletes their data @p1', () => {
	test('opening the link deletes nothing, with and without JavaScript', async ({
		browser
	}, testInfo) => {
		test.setTimeout(180_000);
		const world = await createDayMemberWorld();
		const buyer = await createBuyer();
		const mira = newPerson('Mira Example');
		await buyViaApi(buyer, world, [mira]);
		const { path } = await personInbox(mira);

		const context = await browser.newContext({ javaScriptEnabled: false });
		try {
			const page = await context.newPage();
			const pass = new PassPage(page);
			for (let visit = 1; visit <= 2; visit++) {
				await page.goto(path);
				await expect(pass.heading('Your ticket')).toBeVisible();
				await expect(pass.text(mira.email)).toBeVisible();
			}
			await shot(page, testInfo, '30-person-page-without-javascript');
		} finally {
			await context.close();
		}
		expect(await readPass(path)).toMatchObject({ state: 'waiting', email: mira.email });
	});

	test('one question, then the data and the QR code are gone; the buyer keeps the ticket', async ({
		page,
		browser
	}, testInfo) => {
		test.setTimeout(240_000);
		const world = await createDayMemberWorld();
		const buyer = await createBuyer();
		const mira = newPerson('Mira Example');
		await buyViaApi(buyer, world, [mira]);
		const { path } = await personInbox(mira);
		const oldCode = await passCode(path);
		const ticket = await ticketOf(buyer, world, mira);

		const pass = new PassPage(page);
		await gotoHydrated(page, path);
		await expect(pass.heading('Your ticket')).toBeVisible();
		await expect(pass.qrCode).toBeVisible();
		await expect(pass.text(CHECK_IN_SENTENCE)).toBeVisible();
		await expect(pass.text(HOUSE_RULES)).toBeVisible();
		await expect(pass.text(mira.fullName)).toBeVisible();
		await expect(pass.file('Download PDF')).toBeVisible();
		await expectNoAxeViolations(pass.main, 'the waiting page');
		await shot(page, testInfo, '31-person-page-waiting');

		await pass.askDelete.click();
		await expect(pass.question).toBeVisible();
		await expect(pass.hashNote).toBeVisible();
		await expect(pass.text('also in a file or wallet pass that you saved')).toBeVisible();
		await expect(pass.confirmDelete).not.toBeFocused();
		await expectNoAxeViolations(pass.main, 'the delete question');
		await shot(page, testInfo, '32-person-page-question');
		await pass.keep.click();
		await expect(pass.question).toBeHidden();
		expect((await readPass(path))?.state).toBe('waiting');

		await pass.askDelete.click();
		await pass.confirmDelete.click();
		await expect(pass.heading('Your data is deleted')).toBeVisible({ timeout: 15_000 });
		await expect(pass.qrCode).toHaveCount(0);
		await expectNoAxeViolations(pass.main, 'the deleted page');
		await shot(page, testInfo, '33-person-page-deleted');
		expect(await readPass(path)).toMatchObject({
			state: 'deleted',
			full_name: null,
			email: null,
			code: null
		});

		const staff = await pageFor(browser, world.org.owner);
		try {
			const door = new DoorPage(staff);
			await door.open(world);
			await door.scan(oldCode);
			await expect(door.notFound).toBeVisible({ timeout: 15_000 });
			await shot(staff, testInfo, '34-door-old-code-refused');
		} finally {
			await staff.context().close();
		}
		const missing = await refusal(checkInViaApi(world, ticket.id));
		expect(missing).toMatchObject({ status: 409, code: 'day_member_missing' });
		expect(await dayRegister(world)).toHaveLength(0);

		const buyerPage = await pageFor(browser, buyer);
		try {
			const tickets = new BuyerTicketsPage(buyerPage);
			await tickets.openTicket('Data deleted');
			await expect(tickets.text(/name and email of this person were deleted/)).toBeVisible();
			await expect(tickets.dialog).not.toContainText(mira.email);
			await expect(tickets.actions).toHaveCount(0);
			await expectNoAxeViolations(tickets.dialog, 'the ticket of a deleted person');
			await shot(buyerPage, testInfo, '35-buyer-data-deleted', tickets.dialog);

			const checkout = new DayMemberCheckoutPage(buyerPage, world.tier.name);
			await checkout.open(world.event.path, 1);
			await checkout.ownTicket.uncheck();
			await checkout.person(1).fill(mira);
			await checkout.acceptBoxes();
			await checkout.claim();
			await expect(checkout.person(1).error('declined')).toBeVisible({ timeout: 15_000 });
			await shot(buyerPage, testInfo, '36-checkout-declined-address', checkout.sheet.body);
		} finally {
			await buyerPage.context().close();
		}

		const kept = await buyerTickets(buyer, world);
		expect(
			kept.map((row) => row.id),
			'the buyer keeps the ticket, and got no other'
		).toEqual([ticket.id]);
		expect(kept[0]).toMatchObject({ status: 'active', day_member: { state: 'deleted' } });
	});
});
