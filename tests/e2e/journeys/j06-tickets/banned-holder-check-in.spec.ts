import { test, expect } from '../../support/fixtures';
import {
	addToBlacklist,
	claimTicketViaApi,
	createOrganization,
	createTicketedEvent,
	createVerifiedUser
} from '../../support/factories';
import { authenticateContext } from '../../support/session';
import { gotoHydrated, waitForClientAuth } from '../../support/navigation';

// Staff check in the holder of a ticket who was banned AFTER they got it. The
// ban keeps the ticket, the check-in goes through, and the owner gets a warning
// that names the organization and stays until they close it.
//
// Isolation: throwaway-owned org, throwaway event and attendee.

test.describe('J6 check-in of a banned holder @p2', () => {
	test('checks in and keeps a warning on screen until staff close it', async ({ browser }) => {
		test.setTimeout(120_000);

		const org = await createOrganization();
		const attendee = await createVerifiedUser('BannedHolder');
		const event = await createTicketedEvent({
			owner: org.owner,
			orgSlug: org.slug,
			// Check-in opens 1 hour before the start by default; the event starts in a week.
			event: { check_in_starts_at: new Date(Date.now() - 60 * 60 * 1000).toISOString() }
		});
		if (!event.freeTierId) throw new Error('arranged event is missing its free tier');

		// Order matters: the ticket first, then the ban.
		const ticket = await claimTicketViaApi(attendee, event.id, event.freeTierId);
		expect(ticket.status).toBe('active');
		await addToBlacklist(org.owner, org.slug, {
			email: attendee.email,
			reason: 'E2E banned-holder check-in'
		});

		const context = await browser.newContext();
		await authenticateContext(context, org.owner);
		const page = await context.newPage();
		await gotoHydrated(page, `/org/${org.slug}/admin/events/${event.id}/tickets`);
		await waitForClientAuth(page);

		await page.getByRole('button', { name: 'Scan QR Code to Check In' }).click();
		const scanner = page.getByRole('dialog', { name: 'Scan QR Code' });
		await scanner.getByLabel('Enter ticket code manually').fill(ticket.id);
		await scanner.getByRole('button', { name: 'Check in' }).click();

		const confirm = page.getByRole('dialog', { name: 'Check In Attendee' });
		await expect(confirm).toBeVisible({ timeout: 15_000 });
		await confirm.getByRole('button', { name: 'Check In', exact: true }).click();
		await expect(confirm).not.toBeVisible({ timeout: 15_000 });

		// The status badge, not the "Checked In" label of the stats. The event has this
		// one ticket (a table row on desktop, a card on mobile).
		await expect(
			page.getByTestId('status-badge').filter({ hasText: /Checked In/i, visible: true })
		).toBeVisible({ timeout: 15_000 });

		const warning = page.locator('[data-sonner-toast]').filter({
			hasText: `This person is banned from ${org.name}. You decide whether they can stay.`
		});
		await expect(warning).toBeVisible({ timeout: 15_000 });
		// Longer than the default toast lifetime (4 s): this one must not expire.
		// A fixed wait is the point here: there is no event to wait for.
		await page.waitForTimeout(7_000);
		await expect(warning).toBeVisible();

		await warning.getByRole('button', { name: 'Close toast' }).click();
		await expect(warning).not.toBeVisible();

		await context.close();
	});
});
