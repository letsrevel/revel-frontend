import { test, expect } from '../../support/fixtures';
import { createTicketedEvent, uniqueName } from '../../support/factories';
import { gotoHydrated, waitForClientAuth } from '../../support/navigation';
import type { Page } from '@playwright/test';

// Backend #1996 — when check-in opens, in the event editor.
// - A stored lead outside the list (45 minutes) shows as itself and survives an unrelated save.
// - A chosen lead, and an exact time, are stored and shown again after a reload.
// - A closing time before the opening is refused with the backend's text at the field.
//
// Isolation: each test API-arranges its own event.

async function openEditor(page: Page, orgSlug: string, eventId: string): Promise<void> {
	await gotoHydrated(page, `/org/${orgSlug}/admin/events/${eventId}/edit`);
	await waitForClientAuth(page);
	await expect(opensSelect(page)).toBeVisible({ timeout: 15_000 });
}

const opensSelect = (page: Page) => page.getByLabel('Check-in opens', { exact: true });
const save = (page: Page) =>
	page.getByRole('button', { name: 'Save', exact: true }).first().click();
const saved = (page: Page) =>
	expect(page.getByText('Event updated successfully!')).toBeVisible({ timeout: 20_000 });

test.describe('J10 check-in lead time @p1', () => {
	test('an unusual stored lead survives a save, then a chosen lead and an exact time are stored', async ({
		asOwner
	}) => {
		test.setTimeout(120_000);
		const event = await createTicketedEvent({ event: { check_in_lead_minutes: 45 } });
		const page = asOwner;

		await openEditor(page, event.orgSlug, event.id);
		await expect(opensSelect(page)).toHaveValue('45');
		await expect(page.getByText(/^Check-in opens: /)).toBeVisible();
		await page.locator('#event-name').fill(uniqueName('Lead'));
		await save(page);
		await saved(page);

		await openEditor(page, event.orgSlug, event.id);
		await expect(opensSelect(page)).toHaveValue('45');
		await opensSelect(page).selectOption('120');
		await save(page);
		await saved(page);

		await openEditor(page, event.orgSlug, event.id);
		await expect(opensSelect(page)).toHaveValue('120');
		await opensSelect(page).selectOption('exact');
		const exact = page.getByLabel('Exact opening time');
		await expect(exact).not.toHaveValue('');
		const opening = await exact.inputValue();
		await save(page);
		await saved(page);

		await openEditor(page, event.orgSlug, event.id);
		await expect(opensSelect(page)).toHaveValue('exact');
		await expect(page.getByLabel('Exact opening time')).toHaveValue(opening);
	});

	test('a closing time before the opening is refused at its field', async ({ asOwner }) => {
		const event = await createTicketedEvent();
		const page = asOwner;
		await openEditor(page, event.orgSlug, event.id);

		// Read the time three hours before the start from the form, then close check-in at that time.
		await opensSelect(page).selectOption('180');
		await opensSelect(page).selectOption('exact');
		const threeHoursBefore = await page.getByLabel('Exact opening time').inputValue();
		await opensSelect(page).selectOption('60');
		await expect(page.getByLabel('Exact opening time')).toHaveCount(0);
		const closes = page.getByLabel('Check-in Closes At');
		await closes.fill(threeHoursBefore);
		await save(page);

		await expect(closes).toHaveAttribute('aria-invalid', 'true', { timeout: 15_000 });
		await expect(page.locator('#check-in-ends-error')).toContainText('Check-in ends at');
	});
});
