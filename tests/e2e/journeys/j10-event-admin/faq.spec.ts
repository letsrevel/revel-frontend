import { test, expect } from '../../support/fixtures';
import { createTicketedEvent, uniqueName } from '../../support/factories';
import { gotoHydrated, waitForClientAuth } from '../../support/navigation';

// J10 FAQ (#1434): the organizer adds a question in the event editor's FAQ
// section, saves through the SaveBar, and a logged-out guest sees it as an
// expandable question on the public event page (SSR).

test.describe('J10 event FAQ @p2', () => {
	test('a FAQ entry saved in the editor shows on the public page', async ({ asOwner, browser }) => {
		const event = await createTicketedEvent({
			freeTier: false,
			event: { requires_ticket: false }
		});

		const page = asOwner;
		await gotoHydrated(page, `/org/${event.orgSlug}/admin/events/${event.id}/edit`);
		await waitForClientAuth(page);

		const question = uniqueName('Is there parking');
		await page.getByRole('button', { name: 'Add question' }).click();
		await page.getByRole('textbox', { name: /^Question 1/ }).fill(question);
		await page
			.getByRole('textbox', { name: 'Answer 1' })
			.fill('Yes, free parking behind the venue.');

		// The FAQ is the last write of the save: wait for its response, not only the toast.
		const faqSaved = page.waitForResponse(
			(res) =>
				res.url().includes(`/api/event-admin/${event.id}/faq`) && res.request().method() === 'PUT',
			{ timeout: 30_000 }
		);
		await page.getByRole('button', { name: 'Save', exact: true }).first().click();
		expect((await faqSaved).status()).toBe(200);
		await expect(page.getByText('Event updated successfully!')).toBeVisible({ timeout: 20_000 });

		const guestContext = await browser.newContext();
		const guestPage = await guestContext.newPage();
		const faq = guestPage.getByRole('region', { name: 'Frequently asked questions' });
		// A fresh event has been seen to 404 for a guest for a moment under a loaded suite
		// (mobile-chrome flake): reload until the page and its FAQ show. Root cause: #1467.
		await expect(async () => {
			await guestPage.goto(event.path);
			await expect(faq).toBeVisible({ timeout: 5_000 });
		}).toPass({ timeout: 45_000 });
		await faq.getByText(question).click();
		await expect(faq.getByText('Yes, free parking behind the venue.')).toBeVisible();
		await guestContext.close();
	});
});
