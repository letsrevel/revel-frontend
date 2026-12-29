import { test, expect } from '../../support/fixtures';
import { expectNoAxeViolations } from '../../support/checkboxes';
import {
	BuyerTicketsPage,
	buyerTickets,
	buyViaApi,
	checkInViaApi,
	createBuyer,
	createDayMemberWorld,
	dayRegister,
	doorTicket,
	eraseDayMembers,
	newPerson,
	pageFor,
	PassPage,
	passCode,
	personInbox,
	readPass,
	refusal,
	staffSearch,
	ticketOf
} from '../../support/day-members';
import { gotoHydrated } from '../../support/navigation';
import { shot } from '../../support/screenshots';

// J35 (#1611), journey (g): the data of a person who did not come is gone after
// the clean-up. It runs the backend command (E2E_BACKEND_DIR).

test.use({ screenshot: 'only-on-failure', trace: 'retain-on-failure' });

test.describe('J35 clean-up after the event @p1', () => {
	test('(g) the no-show is deleted, the checked-in person stays in the register', async ({
		page,
		browser
	}, testInfo) => {
		test.setTimeout(240_000);
		const world = await createDayMemberWorld();
		const buyer = await createBuyer();
		const came = newPerson('Mira Example');
		const noShow = newPerson('Jonas Sample');
		await buyViaApi(buyer, world, [came, noShow]);
		const cameCode = await passCode((await personInbox(came)).path);
		const { path } = await personInbox(noShow);
		const noShowCode = await passCode(path);
		const ticket = await ticketOf(buyer, world, noShow);
		await checkInViaApi(world, cameCode);
		expect(await staffSearch(world, noShow.fullName)).toBe(1);
		expect(await staffSearch(world, noShow.email)).toBe(1);
		// Only the full address finds the person: a part of it must not tell staff whose it is.
		expect(await staffSearch(world, noShow.email.slice(0, -1))).toBe(0);

		expect(await eraseDayMembers(world.event.id)).toMatch(/Changed rows: [1-9]/);

		expect(await readPass(path)).toMatchObject({
			state: 'deleted',
			full_name: null,
			email: null,
			code: null
		});
		expect(await staffSearch(world, noShow.fullName)).toBe(0);
		expect(await staffSearch(world, noShow.email)).toBe(0);
		expect((await refusal(doorTicket(world, noShowCode))).status).toBe(404);
		expect((await dayRegister(world)).map((entry) => entry.email)).toEqual([came.email]);
		const kept = (await buyerTickets(buyer, world)).find((row) => row.id === ticket.id);
		expect(kept?.day_member, 'the buyer keeps the ticket').toMatchObject({
			state: 'deleted',
			full_name: null,
			email: null
		});

		const pass = new PassPage(page);
		await gotoHydrated(page, path);
		await expect(pass.heading('Your data is deleted')).toBeVisible();
		await expect(pass.main).not.toContainText(noShow.email);
		await expectNoAxeViolations(pass.main, 'the page after the clean-up');
		await shot(page, testInfo, '70-person-page-after-clean-up');

		const buyerPage = await pageFor(browser, buyer);
		try {
			const tickets = new BuyerTicketsPage(buyerPage);
			await tickets.openTicket('Data deleted');
			await expect(tickets.dialog).not.toContainText(noShow.email);
			await shot(buyerPage, testInfo, '71-buyer-after-clean-up', tickets.dialog);
		} finally {
			await buyerPage.context().close();
		}
	});
});
