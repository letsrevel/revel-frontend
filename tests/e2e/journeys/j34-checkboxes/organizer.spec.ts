import { test, expect, type Page } from '../../support/fixtures';
import { createTicketedEvent } from '../../support/factories';
import { CheckboxEditorPage, expectNoAxeViolations } from '../../support/checkboxes';
import { gotoHydrated, waitForClientAuth } from '../../support/navigation';
import { shot } from '../../support/screenshots';

// J34 (#1610), journey (a): the organizer sets up to three checkboxes on an
// event and on a ticket tier. Each test makes its own event.

test.use({ screenshot: 'only-on-failure', trace: 'retain-on-failure' });

const HOUSE_RULES = 'I accept the house rules.';
const PHOTOS = 'You may take photos of me at the event.';
const QUIET = 'I will keep the quiet hours.';

async function openAdmin(page: Page, path: string): Promise<void> {
	await gotoHydrated(page, path);
	await waitForClientAuth(page);
}

/** The paths of the PUT requests from now on. */
function trackPuts(page: Page): string[] {
	const paths: string[] = [];
	page.on('request', (request) => {
		if (request.method() === 'PUT') paths.push(new URL(request.url()).pathname);
	});
	return paths;
}

test.describe('J34 organizer checkboxes @p1', () => {
	test('event boxes: blank text blocks the save, limit of three, reorder, reload', async ({
		asOwner: page
	}, testInfo) => {
		test.setTimeout(150_000);
		const event = await createTicketedEvent();
		const editPath = `/org/${event.orgSlug}/admin/events/${event.id}/edit`;
		await openAdmin(page, editPath);
		const editor = new CheckboxEditorPage(page.locator('#section-attendance'));
		const save = page.getByRole('button', { name: 'Save', exact: true }).first();
		const puts = trackPuts(page);
		const eventPut = `/api/event-admin/${event.id}`;

		await editor.add(HOUSE_RULES);
		await expect(editor.required(1)).toBeChecked();
		await editor.add();
		await save.click();
		await expect(page.getByText('Please fix the highlighted errors before saving.')).toBeVisible();
		await expect(editor.blankError(2)).toBeVisible();
		expect(puts.filter((path) => path === eventPut)).toHaveLength(0);
		await shot(page, testInfo, '01-organizer-event-blank-error');

		await editor.fill(2, PHOTOS);
		await editor.required(2).uncheck();
		await expect(editor.blankError(2)).toBeHidden();
		await editor.add(QUIET);
		await expect(editor.addButton).toHaveAttribute('aria-disabled', 'true');
		await expect(editor.limit).toBeVisible();
		await expectNoAxeViolations(editor.root, 'the event checkbox editor');
		await shot(page, testInfo, '02-organizer-event-limit');

		await editor.remove(3);
		await expect(editor.rows).toHaveCount(2);
		await expect(editor.limit).toBeHidden();
		await editor.move(2, 'up');
		const expected = [
			{ text: PHOTOS, required: false },
			{ text: HOUSE_RULES, required: true }
		];
		await editor.expectRows(expected);
		await shot(page, testInfo, '03-organizer-event-boxes');

		await save.click();
		await expect(page.getByText('Event updated successfully!')).toBeVisible({ timeout: 20_000 });
		expect(puts.filter((path) => path === eventPut)).toHaveLength(1);
		await shot(page, testInfo, '04-organizer-event-saved');

		await openAdmin(page, editPath);
		await editor.expectRows(expected);
		await shot(page, testInfo, '05-organizer-event-reloaded');
	});

	test('tier boxes: blank text blocks the save, limit of three, reorder, reload', async ({
		asOwner: page
	}, testInfo) => {
		test.setTimeout(150_000);
		const event = await createTicketedEvent();
		const path = `/org/${event.orgSlug}/admin/events/${event.id}/edit?tab=ticketing`;
		const form = page.getByRole('dialog', { name: /Edit Ticket Tier/ });
		const save = form.getByRole('button', { name: 'Save Changes' });
		const editor = new CheckboxEditorPage(form);

		async function openTier(): Promise<void> {
			await openAdmin(page, path);
			await page.getByRole('button', { name: 'Edit Free Entry' }).click();
			await expect(form).toBeVisible();
		}

		await openTier();
		await editor.add(HOUSE_RULES);
		await editor.add();
		await editor.text(2).click();
		// Leaving the new row without a text shows its error.
		await editor.root.getByRole('heading', { name: 'Checkboxes' }).click();
		await expect(editor.blankError(2)).toBeVisible();
		await expect(save).toBeDisabled();
		await shot(page, testInfo, '06-organizer-tier-blank-error', form);

		await editor.fill(2, PHOTOS);
		await editor.required(2).uncheck();
		await editor.add(QUIET);
		await expect(editor.addButton).toHaveAttribute('aria-disabled', 'true');
		await expect(editor.limit).toBeVisible();
		await expectNoAxeViolations(editor.root, 'the tier checkbox editor');
		await shot(page, testInfo, '07-organizer-tier-limit', form);

		await editor.remove(3);
		await expect(editor.rows).toHaveCount(2);
		await editor.move(1, 'down');
		const expected = [
			{ text: PHOTOS, required: false },
			{ text: HOUSE_RULES, required: true }
		];
		await editor.expectRows(expected);
		await shot(page, testInfo, '08-organizer-tier-boxes', form);

		await expect(save).toBeEnabled();
		await save.click();
		await expect(form).toBeHidden({ timeout: 15_000 });

		await openTier();
		await editor.expectRows(expected);
		await shot(page, testInfo, '09-organizer-tier-reloaded', form);
	});
});
