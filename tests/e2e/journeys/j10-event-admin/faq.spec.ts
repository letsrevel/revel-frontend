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

		await page.getByRole('button', { name: 'Save', exact: true }).first().click();
		await expect(page.getByText('Event updated successfully!')).toBeVisible({ timeout: 20_000 });

		const guestContext = await browser.newContext();
		const guestPage = await guestContext.newPage();
		await guestPage.goto(event.path);
		const faq = guestPage.getByRole('region', { name: 'Frequently asked questions' });
		await expect(faq).toBeVisible({ timeout: 15_000 });
		await faq.getByText(question).click();
		await expect(faq.getByText('Yes, free parking behind the venue.')).toBeVisible();
		await guestContext.close();
	});
});
