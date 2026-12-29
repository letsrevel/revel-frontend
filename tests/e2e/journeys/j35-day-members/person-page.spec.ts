import { test, expect } from '../../support/fixtures';
import { expectNoAxeViolations } from '../../support/checkboxes';
import {
	BUYER_LINK,
	buyAsGuest,
	BuyerTicketsPage,
	buyViaApi,
	CHECK_IN_SENTENCE,
	checkInViaApi,
	createBuyer,
	createDayMemberWorld,
	dayRegister,
	DoorPage,
	GuestBuyerPage,
	HOUSE_RULES,
	linkPath,
	newPerson,
	pageFor,
	PassPage,
	passCode,
	personInbox,
	readPass,
	refusal,
	ticketOf,
	waitForEmailWithLink
} from '../../support/day-members';
import { listEmailIds } from '../../support/mailpit';
import { gotoHydrated } from '../../support/navigation';
import { shot } from '../../support/screenshots';

// J35 (#1611), journey (f): the delete link asks once, then deletes. The old QR
// code is refused, and the buyer keeps the ticket and enters another person.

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

	test('one question, then the data and the QR code are gone; the buyer enters another', async ({
		page,
		browser
	}, testInfo) => {
		test.setTimeout(240_000);
		const world = await createDayMemberWorld();
		const buyer = await createBuyer();
		const mira = newPerson('Mira Example');
		const jonas = newPerson('Jonas Sample');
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
		await expectNoAxeViolations(pass.main, 'the waiting page');
		await shot(page, testInfo, '31-person-page-waiting');

		await pass.askDelete.click();
		await expect(pass.question).toBeVisible();
		await expect(pass.hashNote).toBeVisible();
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
			await tickets.openTicket('Needs a person');
			await expectNoAxeViolations(tickets.dialog, 'the ticket without a person');
			await shot(buyerPage, testInfo, '35-buyer-needs-person', tickets.dialog);

			const form = await tickets.openPersonForm();
			await form.fill(mira);
			await tickets.save();
			await expect(form.error('declined')).toBeVisible({ timeout: 15_000 });
			await shot(buyerPage, testInfo, '36-buyer-declined-address', tickets.dialog);

			await form.fill(jonas);
			await tickets.save();
			await expect(tickets.text('Waiting for the check-in')).toBeVisible({ timeout: 15_000 });
			await expect(tickets.text(`This ticket is for ${jonas.fullName}.`)).toBeVisible();
			await shot(buyerPage, testInfo, '37-buyer-new-person', tickets.dialog);
		} finally {
			await buyerPage.context().close();
		}

		const replaced = await ticketOf(buyer, world, jonas);
		expect(replaced.id, 'the buyer keeps the same ticket').toBe(ticket.id);
		expect(replaced.status).toBe('active');
		const next = await personInbox(jonas);
		expect(await passCode(next.path)).not.toBe(oldCode);
		expect(await readPass(path)).toBeNull();
		await gotoHydrated(page, path);
		await expect(pass.invalid).toBeVisible();
		await shot(page, testInfo, '38-person-page-replaced');
	});

	test('a buyer without a login gets a link and enters another person', async ({
		page
	}, testInfo) => {
		test.setTimeout(240_000);
		const world = await createDayMemberWorld({ event: { can_attend_without_login: true } });
		const mira = newPerson('Mira Example');
		const jonas = newPerson('Jonas Sample');
		const buyerEmail = await buyAsGuest(world, [mira]);
		const first = await waitForEmailWithLink(buyerEmail, BUYER_LINK);
		expect(first.Text).not.toContain(mira.email);
		const seen = await listEmailIds({ to: buyerEmail });
		const { path } = await personInbox(mira);

		const pass = new PassPage(page);
		await gotoHydrated(page, path);
		await pass.askDelete.click();
		await pass.confirmDelete.click();
		await expect(pass.heading('Your data is deleted')).toBeVisible({ timeout: 15_000 });

		const again = await waitForEmailWithLink(buyerEmail, BUYER_LINK, seen);
		expect(again.Text).not.toContain(mira.email);
		const guest = new GuestBuyerPage(page);
		await gotoHydrated(page, linkPath(again, BUYER_LINK));
		const ticket = guest.tickets.first();
		await expect(guest.tickets).toHaveCount(1);
		await expect(ticket).toContainText('Needs a person');
		await expectNoAxeViolations(page.getByRole('main'), 'the page of the guest buyer');
		await shot(page, testInfo, '39-guest-buyer-needs-person');

		await guest.form(ticket).fill(jonas);
		await guest.save(ticket);
		await expect(ticket).toContainText('Saved.', { timeout: 15_000 });
		await expect(ticket).toContainText('Waiting for the check-in');
		await shot(page, testInfo, '40-guest-buyer-saved');
		const next = await personInbox(jonas);
		expect(await readPass(next.path)).toMatchObject({ state: 'waiting', email: jonas.email });
	});
});
