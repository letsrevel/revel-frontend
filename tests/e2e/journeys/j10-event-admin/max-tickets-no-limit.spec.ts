import { test, expect } from '../../support/fixtures';
import { createTicketedEvent, createTicketTier } from '../../support/factories';
import { gotoHydrated, waitForClientAuth } from '../../support/navigation';
import type { Page } from '@playwright/test';

// #1410 — "Max Tickets Per User" on the Ticketing tab.
// - An empty field means "no limit" and survives save + reload (it used to snap to 1).
// - A tier with its own cap is named below the field: the lower of the two applies.
//
// Isolation: each test API-arranges its own event.

async function openTicketingTab(page: Page, orgSlug: string, eventId: string): Promise<void> {
	await gotoHydrated(page, `/org/${orgSlug}/admin/events/${eventId}/edit?tab=ticketing`);
	await waitForClientAuth(page);
	await expect(page.getByRole('heading', { name: 'Ticket Tiers' })).toBeVisible({
		timeout: 15_000
	});
}

test.describe('J10 max tickets no limit @p2', () => {
	test('an emptied max tickets field saves as no limit and stays empty after reload', async ({
		asOwner
	}) => {
		const event = await createTicketedEvent({ event: { max_tickets_per_user: 3 } });
		const page = asOwner;
		await openTicketingTab(page, event.orgSlug, event.id);

		const field = page.getByLabel('Max Tickets Per User', { exact: true });
		await expect(field).toHaveValue('3');
		await expect(field).toHaveAttribute('placeholder', 'No limit');

		await field.fill('');
		await field.blur();
		await expect(field).toHaveValue('');

		await page.getByRole('button', { name: 'Save', exact: true }).first().click();
		await expect(page.getByText('Event updated successfully!')).toBeVisible({ timeout: 20_000 });

		await openTicketingTab(page, event.orgSlug, event.id);
		await expect(page.getByLabel('Max Tickets Per User', { exact: true })).toHaveValue('', {
			timeout: 15_000
		});
	});

	test('a tier with its own limit is named below the event field', async ({ asOwner }) => {
		const event = await createTicketedEvent({ event: { max_tickets_per_user: 2 } });
		await createTicketTier(event.id, {
			name: 'For two',
			payment_method: 'offline',
			price: '20.00',
			price_type: 'fixed',
			total_quantity: 20,
			max_tickets_per_user: 1
		});
		const page = asOwner;
		await openTicketingTab(page, event.orgSlug, event.id);

		await expect(page.getByTestId('max-tickets-tier-overrides')).toContainText('For two (1)', {
			timeout: 15_000
		});
	});
});
