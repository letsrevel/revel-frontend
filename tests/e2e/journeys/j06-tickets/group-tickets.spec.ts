import { test, expect } from '../../support/fixtures';
import {
	createTicketedEvent,
	createTicketTier,
	createVerifiedUser,
	deleteDefaultTier,
	type ThrowawayUser
} from '../../support/factories';
import { ApiClient } from '../../support/api';
import { authenticateContext } from '../../support/session';
import { gotoHydrated, waitForClientAuth } from '../../support/navigation';

// J6 (#1770) — group tickets: a tier with `people_per_ticket` 2 sells one
// ticket for a group of two at one price. Checkout sends two items per group;
// the buyer ends with two tickets that share a `group_id` (the lead's id).
// Cancelling either member cancels the whole group.
//
// Arrange: the event's `max_tickets_per_user` counts PEOPLE and must be at
// least the group size (default cap is 1), so it is set on the event BEFORE
// the group tier is created, or the tier create answers 400. A free tier keeps
// Stripe out of the journey. `require_guest_names` makes the checkout sheet
// ask for the companion's name; the event keeps `require_ticket_names` at its
// default (true), so the lead's name input shows too.
//
// Isolation: own event + throwaway buyer; the auto "General Admission" tier is
// dropped so the group tier is the only claimable one.

interface MyTicketRow {
	id: string;
	status: string;
	group_id?: string | null;
	event: { id: string };
}

async function ticketsForEvent(buyer: ThrowawayUser, eventId: string): Promise<MyTicketRow[]> {
	const api = await ApiClient.login(buyer.email, buyer.password);
	const page = await api.get<{ results: MyTicketRow[] }>('/api/dashboard/tickets?page_size=100');
	return page.results.filter((t) => t.event.id === eventId);
}

test.describe('J6 group tickets @p2', () => {
	test('buy 1 group of 2 → two tickets share a group_id → cancel one cancels both', async ({
		browser
	}) => {
		test.setTimeout(240_000);

		const [event, buyer] = await Promise.all([
			createTicketedEvent({ freeTier: false, event: { max_tickets_per_user: 4 } }),
			createVerifiedUser('Group')
		]);
		await deleteDefaultTier(event.id);
		const tier = await createTicketTier(event.id, {
			name: 'Couples Entry',
			payment_method: 'free',
			price: '0.00',
			price_type: 'fixed',
			people_per_ticket: 2,
			require_guest_names: true,
			allow_user_cancellation: true
		});

		const context = await browser.newContext();
		await authenticateContext(context, buyer);
		const page = await context.newPage();
		try {
			await gotoHydrated(page, event.path);
			await waitForClientAuth(page);

			// The tier card states the group size before anything is picked.
			await expect(page.getByText('per group of 2')).toBeVisible({ timeout: 15_000 });
			await expect(page.getByText('One ticket admits 2 people')).toBeVisible();

			// The stepper counts GROUPS, not people.
			const stepper = page.getByRole('group', { name: `Number of groups for ${tier.name}` });
			await expect(stepper).toBeVisible();
			await stepper.getByRole('button', { name: `Add one ${tier.name}` }).click();
			await expect(stepper.locator('span[aria-live="polite"]')).toHaveText('1');
			// The stepper names its unit, and the cart bar counts people, not tickets.
			await expect(stepper.getByText('group', { exact: true })).toBeVisible();
			await expect(page.getByTestId('cart-summary-bar')).toContainText('2 people');

			// Buy opens the sheet: one group block, a name per person.
			const sheet = page.getByRole('dialog', { name: 'Checkout' });
			await page
				.getByTestId('cart-summary-bar')
				.getByRole('button', { name: /^(Buy|Claim)$/ })
				.click();
			await expect(sheet).toBeVisible();
			await expect(sheet.getByText('Group 1', { exact: true })).toBeVisible();
			await sheet.getByLabel('Name of the main ticket holder (group 1)').fill('E2E Group Lead');
			await sheet.getByLabel('Name of person 2 (group 1)').fill('E2E Group Companion');

			const success = page.getByRole('dialog', { name: 'Your Ticket', exact: true });
			await expect(async () => {
				if (await success.isVisible()) return;
				await sheet.getByRole('button', { name: 'Claim', exact: true }).click();
				await expect(success).toBeVisible({ timeout: 8_000 });
			}).toPass({ timeout: 40_000 });
			// The viewer opens on the MAIN ticket, not on a companion.
			await expect(success.getByTestId('group-lead-badge')).toBeVisible();
			await page.keyboard.press('Escape');

			// API: exactly two active tickets, same group_id, and the lead's id.
			await expect(async () => {
				const tickets = await ticketsForEvent(buyer, event.id);
				expect(tickets).toHaveLength(2);
				const groupId = tickets[0].group_id;
				expect(groupId).toBeTruthy();
				expect(tickets.map((t) => t.group_id)).toEqual([groupId, groupId]);
				expect(tickets.map((t) => t.id)).toContain(groupId);
				expect(tickets.every((t) => t.status === 'active')).toBe(true);
			}).toPass({ timeout: 30_000 });

			// UI: both cards carry the group badge; one is the main ticket.
			await expect(async () => {
				await gotoHydrated(page, '/dashboard/tickets');
				await waitForClientAuth(page);
				await expect(page.getByTestId('group-ticket-badge').first()).toBeVisible({
					timeout: 5_000
				});
			}).toPass({ timeout: 45_000 });
			await expect(page.getByTestId('group-ticket-badge').first()).toHaveText('Group of 2');
			await expect(page.getByTestId('group-lead-badge').first()).toHaveText('Main ticket');

			// Cancel ONE member: the dialog warns that the whole group goes.
			// The buyer is a throwaway account: its only tickets are this group's two.
			// The button's accessible name is its aria-label, not the visible "View Ticket".
			await page.getByRole('button', { name: 'View ticket and QR code' }).first().click();
			const ticketModal = page.getByRole('dialog', { name: 'Your Ticket', exact: true });
			await expect(ticketModal).toBeVisible({ timeout: 15_000 });
			await ticketModal.getByRole('button', { name: 'Cancel ticket' }).click();
			const cancelDialog = page.getByRole('dialog', { name: 'Cancel your ticket' });
			await expect(cancelDialog).toBeVisible({ timeout: 15_000 });
			await expect(cancelDialog.getByTestId('group-cancel-notice')).toBeVisible({
				timeout: 15_000
			});
			await cancelDialog.getByRole('button', { name: 'Confirm cancellation' }).click();
			// The toast, not the card: once cancelled, a card's text also contains "Cancelled".
			await expect(
				page.locator('[data-sonner-toast]').filter({ hasText: 'Ticket cancelled' })
			).toBeVisible({ timeout: 30_000 });

			// API: BOTH tickets ended cancelled.
			await expect(async () => {
				const tickets = await ticketsForEvent(buyer, event.id);
				expect(tickets).toHaveLength(2);
				expect(tickets.map((t) => t.status)).toEqual(['cancelled', 'cancelled']);
			}).toPass({ timeout: 30_000 });

			// UI: after a reload, BOTH cards show Cancelled (StatusBadge always emits
			// data-testid="status-badge"; the group badges override it, so they don't count).
			await page.reload();
			await expect(
				page.getByTestId('status-badge').filter({ hasText: /^\s*Cancelled\s*$/ })
			).toHaveCount(2, { timeout: 30_000 });
		} finally {
			await context.close();
		}
	});
});
