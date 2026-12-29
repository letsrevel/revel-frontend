import type { Page } from '@playwright/test';
import { test, expect } from '../../support/fixtures';
import { createVerifiedUser, uniqueEmail } from '../../support/factories';
import {
	CheckboxGroup,
	createRsvpCheckboxEvent,
	EVENT_LEGEND,
	expectNoAxeViolations,
	trackRsvpRequests
} from '../../support/checkboxes';
import { extractLink, waitForEmail } from '../../support/mailpit';
import { authenticateContext } from '../../support/session';
import { gotoHydrated, waitForClientAuth } from '../../support/navigation';
import { shot } from '../../support/screenshots';

// J34 (#1610), journey (d): the checkboxes of an event without tickets come with
// an RSVP "yes", with an account and as a guest.

test.use({ screenshot: 'only-on-failure', trace: 'retain-on-failure' });

const HOUSE_RULES = 'I accept the house rules.';
const PHOTOS = 'You may take photos of me at the event.';
const BOXES = [
	{ text: HOUSE_RULES, required: true },
	{ text: PHOTOS, required: false }
];
const BOXES_TITLE = 'Before you say yes';
const NOTE_TITLE = 'Confirm your RSVP';
const NOTE_LABEL = /Note for the organizers/;

/** The RSVP card shows a status and "Change RSVP" after an answer. */
async function chooseAnswer(page: Page, answer: 'Yes' | 'No'): Promise<void> {
	const control = page.getByRole('button', { name: /^RSVP Yes|^Change RSVP$/ }).first();
	await expect(control).toBeVisible();
	if ((await control.textContent())?.includes('Change RSVP')) await control.click();
	await page.getByRole('button', { name: new RegExp(`^RSVP ${answer}`) }).click();
}

function rsvpResponse(page: Page, answer: 'yes' | 'no') {
	return page.waitForResponse(
		(response) =>
			response.request().method() === 'POST' &&
			new URL(response.url()).pathname.endsWith(`/rsvp/${answer}`)
	);
}

async function openAttendeePage(page: Page, path: string): Promise<void> {
	await gotoHydrated(page, path);
	await waitForClientAuth(page);
}

test.describe('J34 RSVP with checkboxes @p1', () => {
	test('with an account: unticked, a missing required box is marked, then success', async ({
		browser
	}, testInfo) => {
		const [{ event, boxes }, attendee] = await Promise.all([
			createRsvpCheckboxEvent(BOXES),
			createVerifiedUser('RsvpBoxes')
		]);
		const context = await browser.newContext();
		await authenticateContext(context, attendee);
		const page = await context.newPage();
		await openAttendeePage(page, event.path);
		const requests = await trackRsvpRequests(page);
		const dialog = page.getByRole('dialog', { name: BOXES_TITLE });
		const group = new CheckboxGroup(dialog, EVENT_LEGEND);
		const confirm = dialog.getByRole('button', { name: 'RSVP Yes', exact: true });

		await chooseAnswer(page, 'Yes');
		await expect(dialog).toBeVisible();
		await group.expectUnticked(2);
		await expectNoAxeViolations(dialog, 'the RSVP dialog');
		await shot(page, testInfo, '30-rsvp-dialog-unticked', dialog);

		await confirm.click();
		await group.expectMissing(HOUSE_RULES);
		await group.expectNoError(PHOTOS);
		await expect(group.box(HOUSE_RULES)).toBeFocused();
		expect(requests).toHaveLength(0);
		await expectNoAxeViolations(dialog, 'the RSVP dialog with an error');
		await shot(page, testInfo, '31-rsvp-dialog-missing', dialog);

		await group.tick(HOUSE_RULES);
		await group.expectNoError(HOUSE_RULES);
		await shot(page, testInfo, '32-rsvp-dialog-ticked', dialog);
		const saved = rsvpResponse(page, 'yes');
		await confirm.click();
		expect((await saved).ok()).toBe(true);
		await expect(dialog).toBeHidden();
		await expect(page.getByRole('status').filter({ hasText: "You're attending" })).toBeVisible();
		await shot(page, testInfo, '33-rsvp-success');

		expect(requests).toEqual([
			{
				answer: 'yes',
				body: {
					checkboxes: [
						{ id: boxes[0].id, accepted: true },
						{ id: boxes[1].id, accepted: false }
					]
				}
			}
		]);
		await context.close();
	});

	test('a repeated "yes" asks no boxes, and "no" shows none', async ({ browser }, testInfo) => {
		const [{ event }, attendee] = await Promise.all([
			createRsvpCheckboxEvent(BOXES, { accept_rsvp_notes: true }),
			createVerifiedUser('RsvpAgain')
		]);
		const context = await browser.newContext();
		await authenticateContext(context, attendee);
		const page = await context.newPage();
		await openAttendeePage(page, event.path);
		const requests = await trackRsvpRequests(page);
		const dialog = page.getByRole('dialog', { name: NOTE_TITLE });
		const note = dialog.getByLabel(NOTE_LABEL);
		const group = new CheckboxGroup(dialog, EVENT_LEGEND);
		const confirm = (answer: 'Yes' | 'No') =>
			dialog.getByRole('button', { name: `RSVP ${answer}`, exact: true });

		await chooseAnswer(page, 'Yes');
		await group.expectUnticked(2);
		await note.fill('First note');
		await group.tick(HOUSE_RULES);
		let saved = rsvpResponse(page, 'yes');
		await confirm('Yes').click();
		expect((await saved).ok()).toBe(true);
		await expect(dialog).toBeHidden();

		// A fresh page: the "yes" comes from the server.
		await openAttendeePage(page, event.path);
		await chooseAnswer(page, 'Yes');
		await expect(note).toHaveValue('First note');
		await expect(dialog.getByRole('checkbox')).toHaveCount(0);
		await note.fill('Second note');
		await shot(page, testInfo, '34-rsvp-repeat-yes-note', dialog);
		saved = rsvpResponse(page, 'yes');
		await confirm('Yes').click();
		expect((await saved).ok(), 'the server accepts a repeated "yes" without answers').toBe(true);
		await expect(dialog).toBeHidden();
		await expect(page.getByRole('status').filter({ hasText: "You're going to" })).toBeVisible();
		expect(requests).toHaveLength(2);
		expect(requests[1].body).toEqual({ note: 'Second note' });

		await openAttendeePage(page, event.path);
		await chooseAnswer(page, 'No');
		await expect(note).toBeVisible();
		await expect(dialog.getByRole('checkbox')).toHaveCount(0);
		await shot(page, testInfo, '35-rsvp-no-without-boxes', dialog);
		saved = rsvpResponse(page, 'no');
		await confirm('No').click();
		expect((await saved).ok()).toBe(true);
		expect(requests).toHaveLength(3);
		expect(requests[2].body).not.toHaveProperty('checkboxes');
		await context.close();
	});

	test('as a guest: boxes only with "yes", then the emailed link confirms', async ({
		page
	}, testInfo) => {
		test.setTimeout(150_000);
		const { event, boxes } = await createRsvpCheckboxEvent(BOXES, {
			can_attend_without_login: true
		});
		const email = uniqueEmail('CheckboxRsvp');
		await gotoHydrated(page, event.path);
		const requests = await trackRsvpRequests(page);
		await page.getByRole('button', { name: 'Submit RSVP' }).click();

		const dialog = page.getByRole('dialog', { name: 'RSVP without an account' });
		const group = new CheckboxGroup(dialog, EVENT_LEGEND);
		const submit = dialog.getByRole('button', { name: 'Submit RSVP', exact: true });
		await expect(dialog).toBeVisible();
		await group.expectUnticked(2);

		await dialog.getByRole('radio', { name: "No, I can't make it" }).click();
		await expect(dialog.getByRole('checkbox', { name: HOUSE_RULES })).toHaveCount(0);
		await expect(group.locator).toHaveCount(0);
		await dialog.getByRole('radio', { name: "Yes, I'll be there" }).click();
		await group.expectUnticked(2);

		await expect(async () => {
			await dialog.getByLabel('Email address').fill(email);
			await dialog.getByLabel('First name').fill('Robin');
			await dialog.getByLabel('Last name').fill('Example');
			await expect(dialog.getByLabel('Email address')).toHaveValue(email, { timeout: 2_000 });
			await expect(submit).toBeEnabled({ timeout: 5_000 });
		}).toPass({ timeout: 30_000 });
		await shot(page, testInfo, '36-rsvp-guest-unticked', dialog);

		await submit.click();
		await group.expectMissing(HOUSE_RULES);
		await group.expectNoError(PHOTOS);
		await expect(group.box(HOUSE_RULES)).toBeFocused();
		expect(requests).toHaveLength(0);
		await expectNoAxeViolations(dialog, 'the guest RSVP dialog with an error');
		await shot(page, testInfo, '37-rsvp-guest-missing', dialog);

		await group.tick(HOUSE_RULES);
		await submit.click();
		await expect(dialog.getByText('Check your email!')).toBeVisible({ timeout: 20_000 });
		await shot(page, testInfo, '38-rsvp-guest-check-email', dialog);
		expect(requests).toHaveLength(1);
		expect(requests[0].answer).toBe('yes');
		expect(requests[0].body?.checkboxes).toEqual([
			{ id: boxes[0].id, accepted: true },
			{ id: boxes[1].id, accepted: false }
		]);

		const message = await waitForEmail({ to: email, subject: 'Confirm your RSVP to' });
		expect(message.Subject).toContain(event.name);
		await page.goto(extractLink(message, /confirm-action\?token=/));
		// The confirm POST has no retry of its own: use the page's Try Again.
		await expect(async () => {
			const retry = page.getByRole('button', { name: 'Try Again' });
			if (await retry.isVisible()) await retry.click();
			await expect(page.getByRole('heading', { name: 'RSVP Confirmed!' })).toBeVisible({
				timeout: 10_000
			});
		}).toPass({ timeout: 45_000 });
		await shot(page, testInfo, '39-rsvp-guest-confirmed');
	});
});
