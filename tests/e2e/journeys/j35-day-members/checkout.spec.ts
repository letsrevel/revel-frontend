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
	personInbox,
	PHOTOS,
	refusal,
	shotEmail
} from '../../support/day-members';
import { listEmailIds } from '../../support/mailpit';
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
			await expect(checkout.persons.error('nameRequired')).toBeVisible();
			await expect(checkout.persons.error('emailRequired')).toBeVisible();
			await expectNoAxeViolations(checkout.sheet.dialog, 'the sheet with missing persons');
			await shot(page, testInfo, '10-checkout-missing', checkout.sheet.body);

			await checkout.persons.fill(newPerson('Lena Placeholder'), 0);
			const twin = newPerson('Jonas Sample');
			await checkout.persons.fill(twin, 1);
			await checkout.persons.email(0).fill(twin.email);
			await checkout.claim();
			await expect(checkout.persons.error('duplicate')).toBeVisible();
			await shot(page, testInfo, '11-checkout-duplicate', checkout.sheet.body);

			await checkout.persons.email(0).fill(second.email);
			await checkout.claim();
			await expect(checkout.persons.error('isBuyer')).toBeVisible();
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
			await checkout.persons.fill(persons[0], 0);
			await checkout.persons.fill(persons[1], 1);
			await checkout.acceptBoxes();
			await expectNoAxeViolations(checkout.sheet.dialog, 'the sheet with two persons');
			await shot(page, testInfo, '13-checkout-filled', checkout.sheet.body);
			await checkout.claim();
			await expect(checkout.done).toBeHidden({ timeout: 20_000 });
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
});
