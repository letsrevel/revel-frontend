import { test, expect } from '../../support/fixtures';
import { expectNoAxeViolations } from '../../support/checkboxes';
import { addToBlacklist } from '../../support/factories';
import {
	buyerTickets,
	BuyerTicketsPage,
	buyViaApi,
	checkInViaApi,
	createBuyer,
	createDayMemberWorld,
	DayMemberCheckoutPage,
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
	RegisterPersonPage,
	ticketOf
} from '../../support/day-members';
import { gotoHydrated } from '../../support/navigation';
import { shot } from '../../support/screenshots';

// J35 (#1611), journeys (e) and (h): the check-in writes the membership, by the
// person's own code or by the buyer's copy; a banned person is refused at the
// checkout, or shown to staff when the ban comes later.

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
			const checkIns: string[] = [];
			staff.on('request', (request) => {
				const path = decodeURIComponent(new URL(request.url()).pathname);
				if (request.method() === 'POST' && path.endsWith('/check-in')) checkIns.push(path);
			});
			await door.scan(code);
			await expect(door.confirm).toBeVisible({ timeout: 15_000 });
			// The name of the person; the buyer shows only as the purchaser.
			await expect(door.confirm.getByText(mira.fullName, { exact: true })).toBeVisible();
			await expect(door.confirm).not.toContainText(buyer.email);
			await expect(door.makesMember).toContainText(mira.fullName);
			await expectNoAxeViolations(door.confirm, 'the check-in window of a day member');
			await shot(staff, testInfo, '50-door-own-code', door.confirm);
			await door.checkIn();
			await expect(door.confirm).toBeHidden({ timeout: 15_000 });
			await expect.poll(async () => (await dayRegister(world)).length).toBe(1);
			await expect(door.anyQuestion).toHaveCount(0);
			expect(checkIns, 'one check-in, by the own code').toHaveLength(1);
			expect(checkIns[0]).toContain(`/tickets/${code}/check-in`);
			await shot(staff, testInfo, '51-door-own-code-checked-in');

			const [entry] = await dayRegister(world);
			expect(entry).toMatchObject({
				full_name: mira.fullName,
				email: mira.email,
				acceptance_method: 'check_in'
			});
			expect(entry.accepted_at).toEqual(expect.any(String));

			const register = new RegisterPersonPage(staff);
			await register.open(world, mira.fullName);
			await expect(register.acceptance).toContainText('Accepted at the check-in on');
			await expectNoAxeViolations(register.sheet, 'the register entry of a day member');
			await shot(staff, testInfo, '52-register-own-code', register.sheet);
			const answers = await register.openAnswers(mira.fullName);
			await expect(answers).toContainText(HOUSE_RULES);
			await expect(answers.getByText('Accepted', { exact: true })).toBeVisible();
			await expectNoAxeViolations(answers, 'the checkbox answers of a day member');
			await shot(staff, testInfo, '53-register-own-code-answers', answers);
		} finally {
			await staff.context().close();
		}

		const pass = new PassPage(page);
		await gotoHydrated(page, path);
		await expect(pass.heading('Your day membership is confirmed')).toBeVisible();
		await expect(pass.qrCode).toHaveCount(0);
		await expectNoAxeViolations(pass.main, 'the confirmed page');
		await shot(page, testInfo, '54-person-page-confirmed');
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

			// From the list row: the question comes, and staff can step back.
			await door.openFromList(jonas.fullName);
			await expect(door.confirm).toBeVisible({ timeout: 15_000 });
			await expect(door.confirm.getByText(jonas.fullName, { exact: true })).toBeVisible();
			await door.checkIn();
			const question = door.question(jonas.fullName);
			await expect(question).toBeVisible({ timeout: 15_000 });
			await expect(question).toContainText(world.org.name);
			await expect(door.doNotCheckIn).toBeFocused();
			await expectNoAxeViolations(question, 'the question about the person');
			await shot(staff, testInfo, '55-door-list-question', question);
			await door.doNotCheckIn.click();
			await expect(door.anyQuestion).toBeHidden();
			expect(await dayRegister(world)).toHaveLength(0);

			// From the scanner, with the buyer's copy.
			await door.scan(ticket.id);
			await expect(door.confirm).toBeVisible({ timeout: 15_000 });
			await door.checkIn();
			await expect(question).toBeVisible({ timeout: 15_000 });
			await expect(door.doNotCheckIn).toBeFocused();
			await door.showTexts.click();
			await expect(question.getByText(HOUSE_RULES)).toBeVisible();
			await shot(staff, testInfo, '56-door-buyer-copy-texts', question);
			expect(await dayRegister(world)).toHaveLength(0);

			await door.confirmPerson.click();
			await expect(door.anyQuestion).toBeHidden({ timeout: 15_000 });
			await expect.poll(async () => (await dayRegister(world)).length).toBe(1);
			const [entry] = await dayRegister(world);
			expect(entry).toMatchObject({
				full_name: jonas.fullName,
				email: jonas.email,
				acceptance_method: 'check_in_staff'
			});

			const register = new RegisterPersonPage(staff);
			await register.open(world, jonas.fullName);
			await expect(register.acceptance).toContainText('Checked in on');
			await expect(register.acceptance).toContainText('informed by staff');
			await expect(register.periods).not.toContainText(/accepted|ticked/i);
			await expectNoAxeViolations(register.sheet, 'the register entry checked in by staff');
			await shot(staff, testInfo, '57-register-buyer-copy', register.sheet);
			const answers = await register.openAnswers(jonas.fullName);
			await expect(answers).toContainText(HOUSE_RULES);
			await expect(answers).toContainText('informed by staff');
			await expect(answers).not.toContainText(/accepted|ticked/i);
			await expectNoAxeViolations(answers, 'the checkbox answers checked in by staff');
			await shot(staff, testInfo, '58-register-buyer-copy-answers', answers);
		} finally {
			await staff.context().close();
		}
	});

	test('(h) a banned email and a similar name are refused at the checkout, both alike', async ({
		browser
	}, testInfo) => {
		test.setTimeout(180_000);
		const world = await createDayMemberWorld();
		const buyer = await createBuyer();
		const byEmail = newPerson('Lena Placeholder');
		const byName = newPerson('Mira Exampel');
		const clean = newPerson('Jonas Sample');
		const { owner, slug } = world.org;
		const reason = 'E2E banned day member';
		await addToBlacklist(owner, slug, { email: byEmail.email, reason });
		await addToBlacklist(owner, slug, { first_name: 'Mira', last_name: 'Example', reason });

		const answers = [];
		for (const person of [byEmail, byName]) {
			const refused = await refusal(buyViaApi(buyer, world, [clean, person]));
			expect(refused).toMatchObject({
				status: 400,
				code: 'day_member_refused',
				tier_id: world.tier.id,
				index: 1
			});
			expect(refused.body).not.toMatch(/ban|blacklist/i);
			answers.push(refused.body);
		}
		expect(answers[0], 'no difference between the two cases').toBe(answers[1]);

		const page = await pageFor(browser, buyer);
		try {
			const checkout = new DayMemberCheckoutPage(page, world.tier.name);
			await checkout.open(world.event.path, 2);
			await checkout.person(2).fill(byName);
			await checkout.acceptBoxes();
			await checkout.claim();
			await expect(checkout.person(2).error('refused')).toBeVisible({ timeout: 15_000 });
			await expect(checkout.sheet.dialog).not.toContainText(/banned|blacklist/i);
			await expectNoAxeViolations(checkout.sheet.dialog, 'the sheet with a refused person');
			await shot(page, testInfo, '59-checkout-refused-person', checkout.sheet.body);
		} finally {
			await page.context().close();
		}
		expect(await buyerTickets(buyer, world), 'nothing was sold').toHaveLength(0);
	});

	test('(h) a person banned after the purchase: staff see it, the buyer does not', async ({
		browser
	}, testInfo) => {
		test.setTimeout(240_000);
		const world = await createDayMemberWorld();
		const banned = newPerson('Mira Example');
		const clean = newPerson('Jonas Sample');
		const buyer = await createBuyer();
		await buyViaApi(buyer, world, [banned, clean]);
		await addToBlacklist(world.org.owner, world.org.slug, {
			email: banned.email,
			reason: 'E2E banned day member'
		});

		const buyerPage = await pageFor(browser, buyer);
		try {
			const tickets = new BuyerTicketsPage(buyerPage);
			await tickets.openTicket(`This ticket is for ${banned.fullName}.`);
			await expect(tickets.text('Waiting for the check-in')).toBeVisible();
			await expect(tickets.actions).toHaveCount(0);
			await expect(tickets.dialog).not.toContainText(/banned/i);
			await shot(buyerPage, testInfo, '61-buyer-view-of-banned-person', tickets.dialog);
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
			const warning = `${banned.fullName} is banned from ${world.org.name}. This person does not become a member.`;
			await door.open(world);
			// Staff find the ticket by the person's email, and only that one.
			await expect(door.row(clean.fullName)).toBeVisible({ timeout: 15_000 });
			await door.search(banned.email);
			await expect(door.row(clean.fullName)).toHaveCount(0, { timeout: 15_000 });
			await expect(door.row(banned.fullName)).toBeVisible();
			await shot(staff, testInfo, '62-door-search-by-email');
			// The list row knows no ban: the window must load it before it opens.
			await door.openFromList(banned.fullName);
			await expect(door.bannedWarning).toHaveText(warning, { timeout: 15_000 });
			await expect(door.makesMember).toHaveCount(0);
			await staff.keyboard.press('Escape');
			await expect(door.confirm).toBeHidden();

			await door.scan(code);
			await expect(door.confirm).toBeVisible({ timeout: 15_000 });
			await expect(door.bannedWarning).toHaveText(warning);
			await expect(door.makesMember).toHaveCount(0);
			await expectNoAxeViolations(door.confirm, 'the check-in window of a banned person');
			await shot(staff, testInfo, '60-door-banned', door.confirm);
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
