import { test, expect } from '../../support/fixtures';
import { createOrganization } from '../../support/factories';
import { authenticateContext } from '../../support/session';
import { gotoHydrated, waitForClientAuth } from '../../support/navigation';

// #1517: on a phone the announcement modal must fit the viewport (no sideways
// scroll, footer buttons reachable) and a picked "Send at" time must stay in
// the bound state, shown in the readback under the input.

test.use({ viewport: { width: 375, height: 667 } });

test.describe('J10 announcement modal on a 375px phone @p1', () => {
	test('fits the viewport and keeps the picked schedule time', async ({ browser }) => {
		test.setTimeout(90_000);
		const org = await createOrganization({});
		const context = await browser.newContext({ viewport: { width: 375, height: 667 } });
		await authenticateContext(context, org.owner);
		const page = await context.newPage();
		await gotoHydrated(page, `/org/${org.slug}/admin/announcements`);
		await waitForClientAuth(page);

		await page.getByRole('button', { name: 'New announcement' }).first().click();
		const modal = page.getByRole('dialog', { name: /^(New announcement|Edit announcement)$/ });
		await expect(modal).toBeVisible();
		await modal.getByRole('button', { name: 'All Members' }).click();
		await modal.getByRole('radio', { name: 'Schedule' }).check();

		const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000);
		const sendAtValue = `${tomorrow.toISOString().slice(0, 11)}17:00`;
		const sendAt = modal.getByLabel('Send at');
		await sendAt.fill(sendAtValue);
		await sendAt.dispatchEvent('change');

		// The picked value reaches the bound state: the readback shows it.
		await expect(modal.getByTestId('datetime-readback')).toContainText(/5:00\s?PM|17:00/);
		await expect(sendAt).toHaveValue(sendAtValue);

		// No horizontal overflow inside the dialog, and the dialog fits the viewport.
		const overflow = await modal.evaluate((el) => ({
			scroll: el.scrollWidth,
			client: el.clientWidth,
			right: el.getBoundingClientRect().right,
			inner: window.innerWidth
		}));
		expect(overflow.scroll).toBeLessThanOrEqual(overflow.client);
		expect(overflow.right).toBeLessThanOrEqual(overflow.inner);

		// The footer buttons are reachable and inside the viewport.
		const cancel = modal.getByRole('button', { name: 'Cancel' });
		await cancel.scrollIntoViewIfNeeded();
		const box = await cancel.boundingBox();
		if (!box) throw new Error('Cancel button has no bounding box');
		expect(box.x).toBeGreaterThanOrEqual(0);
		expect(box.x + box.width).toBeLessThanOrEqual(375);
	});

	test('keeps a date and time typed segment by segment (real keystrokes)', async ({ browser }) => {
		test.setTimeout(90_000);
		const org = await createOrganization({});
		// en-GB fixes the segment order to dd/mm/yyyy, hh:mm.
		const context = await browser.newContext({ locale: 'en-GB', timezoneId: 'Europe/Rome' });
		await authenticateContext(context, org.owner);
		const page = await context.newPage();
		await gotoHydrated(page, `/org/${org.slug}/admin/announcements`);
		await waitForClientAuth(page);

		await page.getByRole('button', { name: 'New announcement' }).first().click();
		const modal = page.getByRole('dialog', { name: /^(New announcement|Edit announcement)$/ });
		await modal.getByRole('button', { name: 'All Members' }).click();
		await modal.getByRole('radio', { name: 'Schedule' }).check();

		const sendAt = modal.getByLabel('Send at');
		await sendAt.click({ position: { x: 12, y: 15 } });
		// Partial entry must never be wiped by the component.
		for (const key of ['2', '5', '1', '2']) await page.keyboard.press(key);
		await expect(modal.getByTestId('datetime-readback')).toHaveCount(0);
		for (const key of ['2', '0', '3', '0', 'ArrowRight', '1', '8', '3', '0']) {
			await page.keyboard.press(key);
		}
		await expect(sendAt).toHaveValue('2030-12-25T18:30');
		await expect(modal.getByTestId('datetime-readback')).toContainText(/6:30\s?PM|18:30/);
	});
});
