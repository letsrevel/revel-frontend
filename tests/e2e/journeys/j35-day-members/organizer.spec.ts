import { test, expect } from '../../support/fixtures';
import { attachAdmissionQuestionnaire } from '../../support/factories';
import { expectNoAxeViolations } from '../../support/checkboxes';
import {
	adminTier,
	buyViaApi,
	createBuyer,
	createDayMemberWorld,
	DayMemberTierForm,
	newPerson,
	ownerApi,
	pageFor,
	passAdmission,
	publicTier,
	refusal,
	ticketOf
} from '../../support/day-members';
import { shot } from '../../support/screenshots';

// J35 (#1611), journeys (a) and (i): the organizer allows several day-membership
// tickets per person, also for an event with an admission questionnaire.

test.use({ screenshot: 'only-on-failure', trace: 'retain-on-failure' });

test.describe('J35 organizer: tickets for other people @p1', () => {
	test('(a) a limit above 1 needs the confirmed notice', async ({ browser }, testInfo) => {
		test.setTimeout(180_000);
		const world = await createDayMemberWorld({ limit: 1 });
		const api = await ownerApi(world);
		const tierUrl = `/api/event-admin/${world.event.id}/ticket-tier/${world.tier.id}`;

		const refused = await refusal(api.put(tierUrl, { max_tickets_per_user: 4 }));
		expect(refused.status).toBe(400);
		expect(refused.code).toBe('day_member_notice_required');
		expect((await adminTier(world))?.max_tickets_per_user).toBe(1);

		const page = await pageFor(browser, world.org.owner);
		try {
			const form = new DayMemberTierForm(page);
			await form.open(world);
			await expect(form.maxTickets).toBeEditable();
			await form.maxTickets.fill('4');
			const confirm = form.confirmNotice(world.org.name);
			await expect(form.noticeHeading).toBeVisible();
			// The text of the notice comes from the API.
			await expect(form.notice).toContainText('controller');
			await expect(confirm).not.toBeChecked();

			// Save stays enabled: without the tick the box asks for it.
			await expect(form.save).toBeEnabled();
			await form.save.click();
			await expect(form.missingTick).toBeVisible();
			await expect(confirm).toBeFocused();
			await expect(form.dialog).toBeVisible();
			expect((await adminTier(world))?.max_tickets_per_user).toBe(1);
			await expectNoAxeViolations(form.dialog, 'the tier form with the notice');
			await shot(page, testInfo, '01-organizer-tier-notice', form.dialog);

			await confirm.check();
			await expect(form.missingTick).toBeHidden();
			await shot(page, testInfo, '02-organizer-tier-confirmed', form.dialog);
			await form.save.click();
			await expect(form.dialog).toBeHidden({ timeout: 15_000 });

			const stored = await adminTier(world);
			expect(stored?.max_tickets_per_user).toBe(4);
			expect(stored?.day_member_notice?.version).toEqual(expect.any(String));
			expect((await publicTier(world.org.owner, world))?.day_members_allowed).toBe(true);

			await form.open(world);
			await expect(form.maxTickets).toHaveValue('4');
			await expect(form.confirmedNote).toBeVisible();
			await shot(page, testInfo, '03-organizer-tier-reloaded', form.dialog);
		} finally {
			await page.context().close();
		}
	});

	test('(i) an event with an admission questionnaire can have a limit above 1', async ({
		browser
	}, testInfo) => {
		test.setTimeout(180_000);
		const world = await createDayMemberWorld({ limit: 1 });
		await attachAdmissionQuestionnaire(world.event, world.org.owner);

		const page = await pageFor(browser, world.org.owner);
		try {
			const form = new DayMemberTierForm(page);
			await form.open(world);
			await form.maxTickets.fill('4');
			await form.confirmNotice(world.org.name).check();
			await shot(page, testInfo, '04-organizer-questionnaire-event', form.dialog);
			await form.save.click();
			await expect(form.dialog).toBeHidden({ timeout: 15_000 });
		} finally {
			await page.context().close();
		}
		expect((await adminTier(world))?.max_tickets_per_user).toBe(4);
		expect((await publicTier(world.org.owner, world))?.day_members_allowed).toBe(true);
	});

	test('(i) a questionnaire added later does not stop entries of other people', async () => {
		test.setTimeout(150_000);
		const world = await createDayMemberWorld();
		const buyer = await createBuyer();
		const person = newPerson('Mira Example');

		const questionnaire = await attachAdmissionQuestionnaire(world.event, world.org.owner);
		expect((await publicTier(buyer, world))?.day_members_allowed).toBe(true);

		// The questionnaire is for the buyer: only the buyer answers it.
		await refusal(buyViaApi(buyer, world, [person]));
		await passAdmission(buyer, world, questionnaire.id);
		await buyViaApi(buyer, world, [person]);
		expect((await ticketOf(buyer, world, person)).day_member?.state).toBe('waiting');
	});
});
