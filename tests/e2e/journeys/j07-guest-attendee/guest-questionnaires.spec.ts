import type { Locator, Page } from '@playwright/test';
import { test, expect } from '../../support/fixtures';
import { ApiClient } from '../../support/api';
import {
	TURNSTILE_TEST_TOKEN,
	approveOnlySubmission,
	attachAdmissionQuestionnaire,
	attachQuestionnaire,
	createEventToken,
	createOrganization,
	createTicketTier,
	createTicketedEvent,
	deleteDefaultTier,
	getQuestionnaireId,
	isolatedEmail,
	listSubmissionIds,
	type CreatedEvent,
	type CreatedOrg
} from '../../support/factories';
import { answerAsGuest, guestPost, linkToken } from '../../support/guest-questionnaires';
import { extractLink, listEmailIds, waitForEmail } from '../../support/mailpit';
import { gotoHydrated } from '../../support/navigation';

// J7 (#2118): a person without an account answers the admission questionnaires,
// confirms by email, can delete the answers, and then gets a ticket or RSVPs.
//
// Every test has its own organization: questionnaires stay on the admin index
// of the organization, and Org Alpha's index is what manual-review navigates.
// Every guest uses `isolatedEmail()`: the backend sends at most 3 confirmation
// emails a day to one address, and it drops `+tags` when it counts, so all
// `uniqueEmail()` addresses would share one limit.

const GUEST_EVENT = { can_attend_without_login: true, accept_guest_questionnaires: true };
// The question of attachAdmissionQuestionnaire.
const TEXT_QUESTION = /Why do you want to attend\?/;
const CHOICE = 'A friend told me';

async function createGuestEvent(
	org: CreatedOrg,
	event: Record<string, unknown> = {}
): Promise<CreatedEvent> {
	return createTicketedEvent({
		owner: org.owner,
		orgSlug: org.slug,
		freeTier: false,
		event: { ...GUEST_EVENT, ...event }
	});
}

/** The emailed link of the given path, e.g. `confirm-questionnaire`. */
async function emailedLink(email: string, subject: string, path: string): Promise<string> {
	const message = await waitForEmail({ to: email, subject });
	return extractLink(message, new RegExp(`/${path}\\?token=`));
}

async function fillIdentity(scope: Page | Locator, email: string): Promise<void> {
	await scope.getByLabel('Email address').fill(email);
	await scope.getByLabel('First name').fill('E2E');
	await scope.getByLabel('Last name').fill('Guest');
}

/** The click that sends the answers; the page only asks until then. */
async function confirmAnswers(page: Page): Promise<void> {
	await page.getByRole('button', { name: 'Send my answers', exact: true }).click();
	await expect(page.getByRole('heading', { name: 'Your answers are sent' })).toBeVisible({
		timeout: 20_000
	});
}

/** Follow a guest-action link; its POST has no retry of its own. */
async function confirmAction(page: Page, link: string, heading: string): Promise<void> {
	await page.goto(link);
	await expect(async () => {
		const retry = page.getByRole('button', { name: 'Try Again' });
		if (await retry.isVisible()) await retry.click();
		await expect(page.getByRole('heading', { name: heading })).toBeVisible({ timeout: 10_000 });
	}).toPass({ timeout: 45_000 });
}

test.describe('J7 guest questionnaires @p1', () => {
	test('answers two questionnaires, confirms by email and gets a free ticket', async ({ page }) => {
		test.setTimeout(240_000);

		const org = await createOrganization();
		const event = await createGuestEvent(org);
		await deleteDefaultTier(event.id, org.owner); // one stepper only
		const tier = await createTicketTier(
			event.id,
			{ name: 'Free Entry', payment_method: 'free', price: '0.00' },
			org.owner
		);
		// Attach order is the step order.
		const written = await attachAdmissionQuestionnaire(event, org.owner);
		const choice = await attachQuestionnaire(
			event,
			{
				multiplechoicequestion_questions: [
					{
						question: 'How did you hear about us?',
						is_mandatory: true,
						shuffle_options: false,
						options: [
							{ option: CHOICE, is_correct: true, order: 0 },
							{ option: 'I read the newsletter', order: 1 }
						]
					}
				]
			},
			org.owner
		);
		const email = isolatedEmail('GuestQuestionnaire');
		const next = page.getByRole('button', { name: 'Next', exact: true });
		const answer = page.getByLabel(TEXT_QUESTION);
		const option = page.getByRole('radio', { name: CHOICE });

		await gotoHydrated(page, event.path);
		// The sidebar renders twice (desktop and mobile).
		await page
			.getByRole('link', { name: 'Answer the questions' })
			.filter({ visible: true })
			.first()
			.click();
		await expect(page.getByRole('heading', { level: 2, name: written.name })).toBeVisible();

		await next.click();
		await expect(page.getByRole('heading', { name: 'Some answers are missing' })).toBeVisible();

		await answer.fill('I love this kind of evening.');
		await next.click();
		await expect(page.getByRole('heading', { level: 2, name: choice.name })).toBeVisible();
		await option.check();

		// A reload in the middle keeps the step and both answers.
		await page.reload();
		await page.locator('body[data-hydrated="true"]').waitFor({ state: 'attached' });
		await expect(page.getByRole('button', { name: 'Remove these answers' })).toBeVisible();
		await expect(option).toBeChecked();
		await page.getByRole('button', { name: 'Back', exact: true }).click();
		await expect(answer).toHaveValue('I love this kind of evening.');
		await next.click();
		await expect(option).toBeChecked();
		await next.click();

		await expect(page.getByRole('heading', { name: 'Your contact details' })).toBeVisible();
		await fillIdentity(page, email);
		await page.getByRole('button', { name: 'Send my answers', exact: true }).click();
		await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();

		const link = await emailedLink(email, 'Send your answers for', 'confirm-questionnaire');
		expect(await listEmailIds({ to: email })).toHaveLength(1);

		// Mail scanners open links: the page load must not send the answers.
		await gotoHydrated(page, link);
		await expect(page.getByRole('button', { name: 'Send my answers', exact: true })).toBeVisible();
		expect(await listSubmissionIds(org.owner, written.id)).toHaveLength(0);
		expect(await listSubmissionIds(org.owner, choice.id)).toHaveLength(0);
		await confirmAnswers(page);

		await approveOnlySubmission(org.owner, written.id);
		await approveOnlySubmission(org.owner, choice.id);
		await waitForEmail({
			to: email,
			subject: `Questionnaire Evaluation Result - ${written.name}`
		});
		const result = await waitForEmail({
			to: email,
			subject: `Questionnaire Evaluation Result - ${choice.name}`
		});
		// One confirmation for both questionnaires: a second one would be here by now.
		expect(await listEmailIds({ to: email })).toHaveLength(3);
		// A guest has no account, so the email carries the way to delete.
		extractLink(result, /\/delete-answers\?token=/);

		// The free ticket, as a guest with the same address, from the email's link.
		await gotoHydrated(page, extractLink(result, new RegExp(`/events/${event.id}`)));
		const stepper = page.getByRole('group', { name: `Quantity for ${tier.name}` });
		await expect(stepper).toBeVisible({ timeout: 15_000 });
		await stepper.getByRole('button', { name: `Add one ${tier.name}` }).click();
		await expect(stepper.locator('span[aria-live="polite"]')).toHaveText('1');
		await page
			.getByTestId('cart-summary-bar')
			.getByRole('button', { name: /^(Buy|Claim)$/ })
			.click();

		const sheet = page.getByRole('dialog', { name: 'Checkout' });
		await expect(sheet).toBeVisible();
		const checkEmail = page.getByRole('dialog', { name: 'Check your email!' });
		// Submit clicks are occasionally dropped while the dialog re-renders.
		await expect(async () => {
			if (await checkEmail.isVisible()) return;
			await fillIdentity(sheet, email);
			await sheet.getByLabel('Name for ticket 1').fill('E2E Guest');
			await sheet.getByRole('button', { name: 'Claim', exact: true }).click();
			await expect(checkEmail).toBeVisible({ timeout: 10_000 });
		}).toPass({ timeout: 60_000 });

		const ticketLink = await emailedLink(email, 'Confirm your ticket for', 'confirm-action');
		await confirmAction(page, ticketLink, 'Ticket Confirmed!');

		const owner = await ApiClient.login(org.owner.email, org.owner.password);
		const tickets = await owner.get<{ results: unknown[] }>(
			`/api/event-admin/${event.id}/tickets?search=${encodeURIComponent(email)}`
		);
		expect(tickets.results).toHaveLength(1);
	});

	test('deletes the answers from the emailed link and keeps the RSVP', async ({ page }) => {
		test.setTimeout(180_000);

		const org = await createOrganization();
		const event = await createGuestEvent(org, { requires_ticket: false });
		const questionnaire = await attachAdmissionQuestionnaire(event, org.owner);
		const email = isolatedEmail('GuestDelete');
		const guest = { email, first_name: 'E2E', last_name: 'Guest' };

		// Arrange through the API: answers sent, confirmed, approved, then an RSVP.
		const message = await answerAsGuest(event, questionnaire.id, org.owner, guest);
		await approveOnlySubmission(org.owner, questionnaire.id);
		await guestPost(`/api/events/${event.id}/rsvp/yes/public`, {
			...guest,
			turnstile_token: TURNSTILE_TEST_TOKEN
		});
		const rsvpLink = await emailedLink(email, 'Confirm your RSVP to', 'confirm-action');
		await guestPost('/api/events/guest-actions/confirm', { token: linkToken(rsvpLink) });

		await gotoHydrated(page, extractLink(message, /\/delete-answers\?token=/));
		await expect(page.getByRole('heading', { name: 'Delete your answers' })).toBeVisible();
		await expect(
			page.getByText(`You answered questions of ${org.name} for ${event.name}.`)
		).toBeVisible();
		await expect(page.getByRole('listitem').filter({ hasText: questionnaire.name })).toBeVisible();
		await expect(
			page.getByText('Tickets and RSVPs that you already have stay as they are.')
		).toBeVisible();
		await expect(page.getByText(/that approval ends for this event/)).toBeVisible();
		// The load only reads.
		expect(await listSubmissionIds(org.owner, questionnaire.id)).toHaveLength(1);

		// The trigger is a <summary>: the question works without JavaScript too.
		await page.getByText('Delete my answers', { exact: true }).click();
		await expect(
			page.getByRole('heading', { name: 'Delete your answers for good?' })
		).toBeVisible();
		await page.getByRole('button', { name: 'Yes, delete them' }).click();
		await expect(page.getByRole('heading', { name: 'Your answers are deleted' })).toBeVisible();

		expect(await listSubmissionIds(org.owner, questionnaire.id)).toHaveLength(0);
		const owner = await ApiClient.login(org.owner.email, org.owner.password);
		const rsvps = await owner.get<{ results: Array<{ status: string }> }>(
			`/api/event-admin/${event.id}/rsvps?search=${encodeURIComponent(email)}`
		);
		expect(rsvps.results.map((rsvp) => rsvp.status)).toEqual(['yes']);
	});

	test('a one-use invitation link to a private event covers the answers and the RSVP', async ({
		page,
		browser
	}) => {
		test.setTimeout(240_000);

		const org = await createOrganization();
		const event = await createGuestEvent(org, { requires_ticket: false, visibility: 'private' });
		const questionnaire = await attachAdmissionQuestionnaire(event, org.owner);
		const invitation = await createEventToken(event.id, { owner: org.owner, maxUses: 1 });
		const email = isolatedEmail('GuestInvited');
		const title = { level: 1, name: event.name } as const;

		await gotoHydrated(page, `${event.path}?et=${invitation.id}`);
		await page
			.getByRole('link', { name: 'Answer the questions' })
			.filter({ visible: true })
			.first()
			.click();
		await expect(page.getByRole('heading', { level: 2, name: questionnaire.name })).toBeVisible();
		await page.getByLabel(TEXT_QUESTION).fill('A friend invited me.');
		await page.getByRole('button', { name: 'Next', exact: true }).click();
		await expect(page.getByRole('heading', { name: 'Your contact details' })).toBeVisible();
		await fillIdentity(page, email);
		await page.getByRole('button', { name: 'Send my answers', exact: true }).click();
		await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();
		const link = await emailedLink(email, 'Send your answers for', 'confirm-questionnaire');

		// The email often opens on another device, which has no invitation cookie.
		const mailContext = await browser.newContext();
		const mailPage = await mailContext.newPage();
		// Control: without the link, this device cannot see the event.
		expect((await mailPage.goto(event.path))?.status()).toBe(404);
		await gotoHydrated(mailPage, link);
		await confirmAnswers(mailPage);
		await mailPage.getByRole('link', { name: 'Back to the event' }).click();
		await expect(mailPage.getByRole('heading', title)).toBeVisible();
		await mailContext.close();

		await approveOnlySubmission(org.owner, questionnaire.id);
		const result = await waitForEmail({
			to: email,
			subject: `Questionnaire Evaluation Result - ${questionnaire.name}`
		});
		const eventLink = extractLink(result, new RegExp(`/events/${event.id}\\?et=`));

		const rsvpContext = await browser.newContext();
		const rsvpPage = await rsvpContext.newPage();
		await gotoHydrated(rsvpPage, eventLink);
		await expect(rsvpPage.getByRole('heading', title)).toBeVisible();
		await rsvpPage.getByRole('button', { name: 'Submit RSVP' }).click();
		const dialog = rsvpPage.getByRole('dialog', { name: 'RSVP without an account' });
		await expect(dialog).toBeVisible();
		await expect(async () => {
			await fillIdentity(dialog, email);
			await expect(dialog.getByLabel('Email address')).toHaveValue(email, { timeout: 2_000 });
		}).toPass({ timeout: 30_000 });
		await dialog.getByRole('button', { name: 'Submit RSVP' }).click();
		await expect(dialog.getByText('Check your email!')).toBeVisible();

		const rsvpLink = await emailedLink(email, 'Confirm your RSVP to', 'confirm-action');
		await confirmAction(rsvpPage, rsvpLink, 'RSVP Confirmed!');
		await rsvpContext.close();

		const owner = await ApiClient.login(org.owner.email, org.owner.password);
		const rsvps = await owner.get<{ results: Array<{ status: string }> }>(
			`/api/event-admin/${event.id}/rsvps?search=${encodeURIComponent(email)}`
		);
		expect(rsvps.results.map((rsvp) => rsvp.status)).toEqual(['yes']);
	});

	test('with the switch off, a logged-out person gets no card and must log in', async ({
		page
	}) => {
		const org = await createOrganization();
		// Guests can RSVP, but the organizer does not let them answer.
		const event = await createGuestEvent(org, {
			requires_ticket: false,
			accept_guest_questionnaires: false
		});
		const questionnaire = await attachAdmissionQuestionnaire(event, org.owner);
		const questionnaireId = await getQuestionnaireId(org.owner, questionnaire.id);

		await gotoHydrated(page, event.path);
		// The page is complete before the card is asserted absent.
		await expect(page.getByRole('button', { name: 'Submit RSVP' })).toBeVisible();
		await expect(page.getByRole('link', { name: 'Answer the questions' })).toHaveCount(0);

		await page.goto(`${event.path}/questionnaire/${questionnaireId}`);
		await expect(page).toHaveURL(/\/login\?.*returnUrl=/);
	});
});
