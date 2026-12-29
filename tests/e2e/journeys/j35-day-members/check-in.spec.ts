import { test, expect } from '../../support/fixtures';
import { expectNoAxeViolations } from '../../support/checkboxes';
import { addToBlacklist } from '../../support/factories';
import {
	BuyerTicketsPage,
	buyViaApi,
	checkInViaApi,
	createBuyer,
	createDayMemberWorld,
	dayRegister,
	DoorPage,
	doorTicket,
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
import { openPersonSheet, registerEntry, registerPath } from '../../support/member-register';
import { gotoHydrated, waitForClientAuth } from '../../support/navigation';
import { shot } from '../../support/screenshots';

// J35 (#1611), journeys (e) and (h): the check-in writes the membership, by the
// person's own code or by the buyer's copy; a banned person gets none.

test.use({ screenshot: 'only-on-failure', trace: 'retain-on-failure' });

test.describe('J35 check-in of a day member @p1', () => {
	test("(e) the person's own code: no question, the register shows the check-in", async ({
		page,
		browser
	}, testInfo) => {
		test.setTimeout(240_000);
		const world = await createDayMemberWorld();
		const buyer = await createBuyer();
		const mira = newPerson('Mira Example');
		await buyViaApi(buyer, world, [mira]);
		const { path } = await personInbox(mira);
		const code = await passCode(path);
		expect(await dayRegister(world)).toHaveLength(0);

		const staff = await pageFor(browser, world.org.owner);
		try {
			const door = new DoorPage(staff);
			await door.open(world);
			await door.scan(code);
			await expect(door.confirm).toBeVisible({ timeout: 15_000 });
			await expect(door.confirm.getByText(mira.fullName).first()).toBeVisible();
			await expectNoAxeViolations(door.confirm, 'the check-in window of a day member');
			await shot(staff, testInfo, '50-door-own-code', door.confirm);
			await door.checkIn();
			await expect(door.confirm).toBeHidden({ timeout: 15_000 });
			await expect(door.question).toHaveCount(0);
			await shot(staff, testInfo, '51-door-own-code-checked-in');

			await expect.poll(async () => (await dayRegister(world)).length).toBe(1);
			const [entry] = await dayRegister(world);
			expect(entry).toMatchObject({
				full_name: mira.fullName,
				email: mira.email,
				acceptance_method: 'check_in'
			});
			expect(entry.accepted_at).toEqual(expect.any(String));
			expect(entry.accepted_checkboxes).toEqual([
				expect.objectContaining({ accepted: true, accepted_via: 'check_in' })
			]);

			await gotoHydrated(staff, registerPath(world.org.slug, 'day'));
			await waitForClientAuth(staff);
			await expect(registerEntry(staff, mira.fullName)).toBeVisible({ timeout: 15_000 });
			const sheet = await openPersonSheet(staff, mira.fullName);
			// TODO(#1611): where the register shows the accepted texts, and in which words.
			await expect(sheet.getByText(HOUSE_RULES).first()).toBeVisible();
			await expect(sheet.getByText(/informed by staff/i)).toHaveCount(0);
			await expectNoAxeViolations(sheet, 'the register entry of a day member');
			await shot(staff, testInfo, '52-register-own-code', sheet);
		} finally {
			await staff.context().close();
		}

		const pass = new PassPage(page);
		await gotoHydrated(page, path);
		await expect(pass.heading('Your day membership is confirmed')).toBeVisible();
		await expect(pass.qrCode).toHaveCount(0);
		await expectNoAxeViolations(pass.main, 'the confirmed page');
		await shot(page, testInfo, '53-person-page-confirmed');
		expect(await readPass(path)).toMatchObject({ full_name: null, email: null, code: null });
		expect((await refusal(checkInViaApi(world, code))).status).toBeGreaterThanOrEqual(400);
	});

	test("(e) the buyer's copy: staff confirm the name first", async ({ browser }, testInfo) => {
		test.setTimeout(240_000);
		const world = await createDayMemberWorld();
		const buyer = await createBuyer();
		const jonas = newPerson('Jonas Sample');
		await buyViaApi(buyer, world, [jonas]);
		await personInbox(jonas);
		const ticket = await ticketOf(buyer, world, jonas);

		const asked = await refusal(checkInViaApi(world, ticket.id));
		expect(asked).toMatchObject({
			status: 409,
			code: 'day_member_confirm_person',
			full_name: jonas.fullName
		});
		expect(asked.body).toContain(HOUSE_RULES);
		expect(await dayRegister(world)).toHaveLength(0);

		const staff = await pageFor(browser, world.org.owner);
		try {
			const door = new DoorPage(staff);
			await door.open(world);
			await door.scan(ticket.id);
			await expect(door.confirm).toBeVisible({ timeout: 15_000 });
			await door.checkIn();
			await expect(door.question).toBeVisible({ timeout: 15_000 });
			await expect(door.question).toContainText(jonas.fullName);
			await expect(door.question).toContainText(world.org.name);
			await expect(door.confirmPerson).toBeVisible();
			await expect(door.confirmPerson).not.toBeFocused();
			await expectNoAxeViolations(door.question, 'the question about the person');
			await shot(staff, testInfo, '54-door-buyer-copy-question', door.question);
			await door.showTexts.click();
			await expect(door.question.getByText(HOUSE_RULES).first()).toBeVisible();
			await shot(staff, testInfo, '55-door-buyer-copy-texts', door.question);
			expect(await dayRegister(world)).toHaveLength(0);

			await door.confirmPerson.click();
			await expect(door.question).toBeHidden({ timeout: 15_000 });
			await expect.poll(async () => (await dayRegister(world)).length).toBe(1);
			const [entry] = await dayRegister(world);
			expect(entry).toMatchObject({
				full_name: jonas.fullName,
				email: jonas.email,
				acceptance_method: 'check_in_staff'
			});
			expect(entry.accepted_checkboxes).toEqual([
				expect.objectContaining({ accepted_via: 'check_in_staff' })
			]);

			await gotoHydrated(staff, registerPath(world.org.slug, 'day'));
			await waitForClientAuth(staff);
			const sheet = await openPersonSheet(staff, jonas.fullName);
			// TODO(#1611): words of the register for `check_in_staff`.
			await expect(sheet.getByText(/informed by staff/i).first()).toBeVisible();
			await expectNoAxeViolations(sheet, 'the register entry checked in by staff');
			await shot(staff, testInfo, '56-register-buyer-copy', sheet);
		} finally {
			await staff.context().close();
		}
	});

	test('(h) a banned person: staff see it, the buyer sees no difference', async ({
		browser
	}, testInfo) => {
		test.setTimeout(240_000);
		const world = await createDayMemberWorld();
		const banned = newPerson('Mira Example');
		const clean = newPerson('Jonas Sample');
		await addToBlacklist(world.org.owner, world.org.slug, {
			email: banned.email,
			reason: 'E2E banned day member'
		});

		const buyers = [await createBuyer(), await createBuyer()];
		const answers = [
			await buyViaApi(buyers[0], world, [banned]),
			await buyViaApi(buyers[1], world, [clean])
		];
		const shape = (answer: (typeof answers)[number]) => ({
			keys: Object.keys(answer).sort(),
			statuses: answer.tickets?.map((ticket) => ticket.status)
		});
		expect(shape(answers[0])).toEqual(shape(answers[1]));
		const views = [];
		for (const [index, person] of [banned, clean].entries()) {
			await personInbox(person);
			const view = (await ticketOf(buyers[index], world, person)).day_member;
			views.push({ ...view, full_name: undefined, email: undefined });
		}
		expect(views[0]).toEqual(views[1]);

		const buyerPage = await pageFor(browser, buyers[0]);
		try {
			const tickets = new BuyerTicketsPage(buyerPage);
			await tickets.openTicketWith(banned.email);
			await expect(tickets.text('Waiting for the check-in')).toBeVisible();
			await expect(tickets.dialog.getByText(/banned/i)).toHaveCount(0);
			await shot(buyerPage, testInfo, '57-buyer-view-of-banned-person', tickets.dialog);
		} finally {
			await buyerPage.context().close();
		}

		const path = (await personInbox(banned)).path;
		const code = await passCode(path);
		expect((await doorTicket(world, code)).day_member).toMatchObject({ banned: true });
		const cleanCode = await passCode((await personInbox(clean)).path);
		expect((await doorTicket(world, cleanCode)).day_member).toMatchObject({ banned: false });

		const staff = await pageFor(browser, world.org.owner);
		try {
			const door = new DoorPage(staff);
			await door.open(world);
			await door.scan(code);
			await expect(door.confirm).toBeVisible({ timeout: 15_000 });
			await expect(door.bannedWarning).toBeVisible();
			await expectNoAxeViolations(door.confirm, 'the check-in window of a banned person');
			await shot(staff, testInfo, '58-door-banned', door.confirm);
			await door.checkIn();
			await expect(door.confirm).toBeHidden({ timeout: 15_000 });
		} finally {
			await staff.context().close();
		}

		// Positive control: the other person's check-in writes an entry.
		await checkInViaApi(world, cleanCode);
		await expect
			.poll(async () => (await dayRegister(world)).map((e) => e.email))
			.toEqual([clean.email]);
	});
});
