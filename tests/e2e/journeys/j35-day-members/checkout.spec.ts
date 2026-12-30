import { test, expect } from '../../support/fixtures';
import { expectNoAxeViolations } from '../../support/checkboxes';
import {
	buyerTickets,
	buyViaApi,
	CHECK_IN_SENTENCE,
	createBuyer,
	createDayMemberWorld,
	dayRegister,
	DayMemberCheckoutPage,
	HOUSE_RULES,
	newPerson,
	pageFor,
	PassPage,
	personInbox,
	PHOTOS,
	refusal,
	shotEmail,
	waitForEmailWithLink
} from '../../support/day-members';
import { extractLink, listEmailIds } from '../../support/mailpit';
import { registerEntry, registerPath } from '../../support/member-register';
import { gotoHydrated, waitForClientAuth } from '../../support/navigation';
import { shot } from '../../support/screenshots';

// J35 (#1611), journeys (b), (c) and (d): the buyer enters the other people,
// each gets an email, and no membership exists before the check-in.

test.use({ screenshot: 'only-on-failure', trace: 'retain-on-failure' });

test.describe('J35 buying day memberships for others @p1', () => {
	test('(b) missing, duplicate and own email are refused', async ({ browser }, testInfo) => {
		test.setTimeout(180_000);
		const world = await createDayMemberWorld();
		const buyer = await createBuyer();
		const mira = newPerson('Mira Example');
		const jonas = newPerson('Jonas Sample');

		for (const [persons, code, index] of [
			[[mira, { ...jonas, email: mira.email }], 'day_member_duplicate', 1],
			[[{ ...mira, email: buyer.email }], 'day_member_is_buyer', 0]
		] as const) {
			const refused = await refusal(buyViaApi(buyer, world, [...persons]));
			expect(refused).toMatchObject({ status: 400, code, tier_id: world.tier.id, index });
		}
		const two = await refusal(
			buyViaApi(buyer, world, [mira], { own: true }).then(() =>
				// A second ticket without a person, on top of the one the buyer holds.
				buyViaApi(buyer, world, [], { own: true })
			)
		);
		expect(two).toMatchObject({ status: 400, code: 'day_member_required' });

		const second = await createBuyer();
		const page = await pageFor(browser, second);
		try {
			const checkout = new DayMemberCheckoutPage(page, world.tier.name);
			await checkout.open(world.event.path, 3);
			await checkout.acceptBoxes();

			await checkout.claim();
			await expect(checkout.ownTicket).toBeChecked();
			for (const number of [2, 3]) {
				await expect(checkout.person(number).error('nameRequired')).toBeVisible();
				await expect(checkout.person(number).error('emailRequired')).toBeVisible();
			}
			await expectNoAxeViolations(checkout.sheet.dialog, 'the sheet with missing persons');
			await shot(page, testInfo, '10-checkout-missing', checkout.sheet.body);

			await checkout.person(2).fill(newPerson('Lena Placeholder'));
			const twin = newPerson('Jonas Sample');
			await checkout.person(3).fill(twin);
			await checkout.person(2).email.fill(twin.email);
			await checkout.claim();
			await expect(checkout.person(3).error('duplicate')).toBeVisible();
			await shot(page, testInfo, '11-checkout-duplicate', checkout.sheet.body);

			await checkout.person(2).email.fill(second.email);
			await checkout.claim();
			await expect(checkout.person(2).error('isBuyer')).toBeVisible();
			await shot(page, testInfo, '12-checkout-own-email', checkout.sheet.body);
			expect(await buyerTickets(second, world)).toHaveLength(0);
		} finally {
			await page.context().close();
		}
	});

	test('(c) (d) each person gets one email; only the buyer is in the register', async ({
		browser
	}, testInfo) => {
		test.setTimeout(240_000);
		const world = await createDayMemberWorld();
		const buyer = await createBuyer();
		const persons = [newPerson('Mira Example'), newPerson('Jonas Sample')];

		const page = await pageFor(browser, buyer);
		try {
			const checkout = new DayMemberCheckoutPage(page, world.tier.name);
			await checkout.open(world.event.path, 3);
			await checkout.person(2).fill(persons[0]);
			await checkout.person(3).fill(persons[1]);
			await checkout.acceptBoxes();
			await expect(checkout.finalNote).toBeVisible();
			await expectNoAxeViolations(checkout.sheet.dialog, 'the sheet with two persons');
			await shot(page, testInfo, '13-checkout-filled', checkout.sheet.body);
			await checkout.claim();
			await expect(checkout.sheet.dialog).toBeHidden({ timeout: 20_000 });
			await shot(page, testInfo, '14-checkout-done');

			const tickets = await buyerTickets(buyer, world);
			expect(tickets).toHaveLength(3);
			expect(tickets.filter((ticket) => !ticket.day_member)).toHaveLength(1);
			for (const person of persons) {
				expect(tickets.map((ticket) => ticket.day_member)).toContainEqual(
					expect.objectContaining({
						state: 'waiting',
						full_name: person.fullName,
						email: person.email
					})
				);
			}

			for (const [index, person] of persons.entries()) {
				const { message, path } = await personInbox(person);
				expect(message.Subject).toContain(`Your ticket for ${world.event.name} from`);
				expect(message.Subject).toContain(buyer.firstName);
				const text = message.Text.replace(/\s+/g, ' ');
				expect(text).toContain(CHECK_IN_SENTENCE);
				expect(text).toContain(HOUSE_RULES);
				expect(text).not.toContain(PHOTOS);
				expect(text).toContain('Delete my data now');
				expect(path).toMatch(/^\/day-member-pass\?token=/);
				const other = persons[1 - index];
				expect(text).not.toContain(other.email);
				expect(await listEmailIds({ to: person.email })).toHaveLength(1);
				await shotEmail(page, testInfo, `1${5 + index}-email-person-${index + 1}`, message);
			}
		} finally {
			await page.context().close();
		}

		// (d) The buyer's own entry is the positive control: grants have run.
		const entries = await dayRegister(world);
		expect(entries).toHaveLength(1);
		expect(entries[0].email).toBe(buyer.email);

		const staff = await pageFor(browser, world.org.owner);
		try {
			await gotoHydrated(staff, registerPath(world.org.slug, 'day'));
			await waitForClientAuth(staff);
			await expect(registerEntry(staff, `${buyer.firstName} ${buyer.lastName}`)).toBeVisible({
				timeout: 15_000
			});
			for (const person of persons) {
				await expect(registerEntry(staff, person.fullName)).toHaveCount(0);
			}
			await shot(staff, testInfo, '17-register-before-check-in');
		} finally {
			await staff.context().close();
		}
	});

	test('(b) a buyer who does not come buys one ticket for another person', async ({
		browser
	}, testInfo) => {
		test.setTimeout(180_000);
		const world = await createDayMemberWorld();
		const buyer = await createBuyer();
		const mira = newPerson('Mira Example');

		const page = await pageFor(browser, buyer);
		try {
			const checkout = new DayMemberCheckoutPage(page, world.tier.name);
			await checkout.open(world.event.path, 1);
			await expect(checkout.ownTicket).toBeChecked();
			await expect(checkout.personGroups).toHaveCount(0);

			await checkout.ownTicket.uncheck();
			await expect(checkout.personGroups).toHaveCount(1);
			await checkout.person(1).fill(mira);
			await checkout.acceptBoxes();
			await expectNoAxeViolations(checkout.sheet.dialog, 'the sheet without an own ticket');
			await shot(page, testInfo, '18-checkout-not-for-me', checkout.sheet.body);
			await checkout.claim();
			await expect(checkout.sheet.dialog).toBeHidden({ timeout: 20_000 });
			await shot(page, testInfo, '19-checkout-not-for-me-done');
		} finally {
			await page.context().close();
		}

		const tickets = await buyerTickets(buyer, world);
		expect(tickets).toHaveLength(1);
		expect(tickets[0].day_member).toMatchObject({ state: 'waiting', email: mira.email });
		await personInbox(mira);
		expect(await dayRegister(world)).toHaveLength(0);
	});

	test('(b) a buyer without a login enters a person and confirms by email', async ({
		page
	}, testInfo) => {
		test.setTimeout(240_000);
		const world = await createDayMemberWorld({ event: { can_attend_without_login: true } });
		const buyer = newPerson('Greta Guestbuyer');
		const mira = newPerson('Mira Example');

		const checkout = new DayMemberCheckoutPage(page, world.tier.name);
		await checkout.open(world.event.path, 2, { guest: true });
		await expect(checkout.ownTicket).toBeChecked();
		await checkout.person(2).fill(mira);
		await checkout.acceptBoxes();
		await checkout.fillGuest(buyer.email);
		// The project's own input: a tap on phones, a click on desktop.
		const info = checkout.sheet.dialog.getByRole('button', {
			name: 'What this person sees about you'
		});
		const tip = page.getByTestId('info-tip');
		await expect(tip).toHaveCount(0);
		if (testInfo.project.use.hasTouch) await info.tap();
		else await info.click();
		await expect(tip).toBeVisible();
		await expect(tip).toHaveText(
			'They see your name, or your email address if we do not have your name, so that they know who bought the ticket.'
		);
		await shot(page, testInfo, '26-guest-email-tooltip');
		await page.keyboard.press('Escape');
		await expect(tip).toHaveCount(0);
		await expect(checkout.sheet.dialog).toBeVisible();
		await expectNoAxeViolations(checkout.sheet.dialog, 'the guest sheet with a person');
		await shot(page, testInfo, '20-guest-checkout-filled', checkout.sheet.body);
		await checkout.claim();
		await expect(checkout.checkYourEmail).toBeVisible({ timeout: 20_000 });
		await shot(page, testInfo, '21-guest-check-email');

		// The buyer's email is the positive control: nothing went to the person yet.
		const message = await waitForEmailWithLink(buyer.email, /confirm-action\?token=/);
		expect(await listEmailIds({ to: mira.email })).toHaveLength(0);

		await checkout.confirmGuestEmail(extractLink(message, /confirm-action\?token=/));
		await shot(page, testInfo, '22-guest-confirmed');
		const { message: toPerson, path } = await personInbox(mira);
		// This buyer gave no name, so the text names the buyer's email address; the subject names nobody.
		expect(toPerson.Subject).toBe(`Your ticket for ${world.event.name}`);
		expect(toPerson.Text.replace(/\s+/g, ' ')).toContain(`${buyer.email} bought a ticket for you`);
		expect(toPerson.HTML).toContain(buyer.email);
		await shotEmail(page, testInfo, '23-guest-email-person', toPerson);

		const view = new PassPage(page);
		await gotoHydrated(page, path);
		await expect(view.heading('Your ticket')).toBeVisible();
		await expect(view.main).toContainText(buyer.email);
		await expectNoAxeViolations(view.main, "the person's page with the buyer's email address");
		await shot(page, testInfo, '24-guest-person-page');
	});

	// No payment is made, so this needs no `stripe listen`; the organization must be
	// connected to Stripe (the seed organization), as for j34 online-payment.
	test('a held online payment locks the people', async ({ browser }, testInfo) => {
		test.setTimeout(180_000);
		const world = await createDayMemberWorld({ online: true });
		const buyer = await createBuyer();
		const mira = newPerson('Mira Example');

		const page = await pageFor(browser, buyer);
		try {
			const checkout = new DayMemberCheckoutPage(page, world.tier.name);
			await checkout.failPaymentStart();
			await checkout.open(world.event.path, 2);
			await checkout.person(2).fill(mira);
			await checkout.acceptBoxes();
			await checkout.sheet.confirm('Pay Now');

			await expect(checkout.paymentError).toBeVisible({ timeout: 20_000 });
			await expect(checkout.lockedNote).toBeVisible();
			await expect(checkout.ownTicket).toBeDisabled();
			await expect(checkout.person(2).name).toBeDisabled();
			await expect(checkout.person(2).email).toBeDisabled();
			await expect(checkout.person(2).email).toHaveValue(mira.email);
			await expectNoAxeViolations(checkout.sheet.dialog, 'the sheet with locked people');
			await shot(page, testInfo, '25-checkout-locked', checkout.sheet.body);
		} finally {
			await page.context().close();
		}
		// Nothing is paid, so the person got no email.
		expect(await listEmailIds({ to: mira.email })).toHaveLength(0);
	});
});
