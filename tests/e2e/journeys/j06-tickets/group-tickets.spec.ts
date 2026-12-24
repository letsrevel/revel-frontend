import { test, expect } from '../../support/fixtures';
import {
	createTicketedEvent,
	createTicketTier,
	createVerifiedUser,
	deleteDefaultTier,
	type ThrowawayUser
} from '../../support/factories';
import { ApiClient } from '../../support/api';
import { PERSONAS } from '../../support/personas';
import { authenticateContext } from '../../support/session';
import { gotoHydrated, waitForClientAuth } from '../../support/navigation';
import {
	completeStripeCheckout,
	expectWebhookEffect,
	requireStripeWebhooks
} from '../../support/stripe';

// J6 (#1770) — group tickets: a tier with `people_per_ticket` 2 sells ONE
// ticket that admits a group of two at one price. The buyer and every
// user-facing surface see one group ticket ("Group ticket, admits 2" plus the
// other person's name); the per-person rows stay internal to the backend.
// Scanning the group ticket checks in the whole group at once.
//
// Arrange: the event's `max_tickets_per_user` counts PEOPLE and must be at
// least the group size (default cap is 1), so it is set on the event BEFORE
// the group tier is created, or the tier create answers 400. A free tier keeps
// Stripe out of the journey. `require_guest_names` makes the checkout sheet
// ask for the second person's name; the event keeps `require_ticket_names` at
// its default (true), so the holder's name input shows too.
//
// Isolation: own event + throwaway buyer; the auto "General Admission" tier is
// dropped so the group tier is the only claimable one.

interface MyTicketRow {
	id: string;
	status: string;
	group_size?: number | null;
	group_members?: Array<{ id: string; guest_name: string }>;
	event: { id: string };
}

async function ticketsForEvent(buyer: ThrowawayUser, eventId: string): Promise<MyTicketRow[]> {
	const api = await ApiClient.login(buyer.email, buyer.password);
	const page = await api.get<{ results: MyTicketRow[] }>('/api/dashboard/tickets?page_size=100');
	return page.results.filter((t) => t.event.id === eventId);
}

/** Buy one group of two straight through the cart checkout (ARRANGE only). */
async function claimGroupViaApi(
	buyer: ThrowawayUser,
	eventId: string,
	tierId: string,
	names: [string, string]
): Promise<{ id: string; status: string }> {
	const api = await ApiClient.login(buyer.email, buyer.password);
	const response = await api.post<{ tickets?: Array<{ id: string; status: string }> }>(
		`/api/events/${eventId}/checkout`,
		{ items: [{ tier_id: tierId, tickets: names.map((guest_name) => ({ guest_name })) }] }
	);
	const tickets = response.tickets ?? [];
	if (tickets.length !== 1) {
		throw new Error(`Group checkout returned ${tickets.length} tickets, expected one group ticket`);
	}
	return tickets[0];
}

const GROUP_TIER = {
	name: 'Couples Entry',
	payment_method: 'free',
	price: '0.00',
	price_type: 'fixed',
	people_per_ticket: 2,
	require_guest_names: true,
	allow_user_cancellation: true
} as const;

test.describe('J6 group tickets @p2', () => {
	test('buy 1 group of 2 → one group ticket with both names → cancel it', async ({ browser }) => {
		test.setTimeout(240_000);

		const [event, buyer] = await Promise.all([
			createTicketedEvent({ freeTier: false, event: { max_tickets_per_user: 4 } }),
			createVerifiedUser('Group')
		]);
		await deleteDefaultTier(event.id);
		const tier = await createTicketTier(event.id, { ...GROUP_TIER });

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
			await sheet.getByLabel('Name of the ticket holder (group 1)').fill('E2E Group Holder');
			await sheet.getByLabel('Name of person 2 (group 1)').fill('E2E Group Friend');

			const success = page.getByRole('dialog', { name: 'Your Ticket', exact: true });
			await expect(async () => {
				if (await success.isVisible()) return;
				await sheet.getByRole('button', { name: 'Claim', exact: true }).click();
				await expect(success).toBeVisible({ timeout: 8_000 });
			}).toPass({ timeout: 40_000 });
			// The viewer shows ONE group ticket with the other person's name.
			await expect(success.getByTestId('group-ticket-badge')).toHaveText('Group ticket, admits 2');
			await expect(success.getByTestId('group-ticket-members')).toHaveText('With E2E Group Friend');
			await page.keyboard.press('Escape');

			// API: exactly ONE ticket for the buyer, admitting two people.
			await expect(async () => {
				const tickets = await ticketsForEvent(buyer, event.id);
				expect(tickets).toHaveLength(1);
				expect(tickets[0].status).toBe('active');
				expect(tickets[0].group_size).toBe(2);
				expect(tickets[0].group_members?.map((p) => p.guest_name)).toEqual(['E2E Group Friend']);
			}).toPass({ timeout: 30_000 });

			// UI: My tickets shows one card with the group badge and the names.
			await expect(async () => {
				await gotoHydrated(page, '/dashboard/tickets');
				await waitForClientAuth(page);
				await expect(page.getByTestId('group-ticket-badge').first()).toBeVisible({
					timeout: 5_000
				});
			}).toPass({ timeout: 45_000 });
			await expect(page.getByTestId('group-ticket-badge')).toHaveCount(1);
			await expect(page.getByTestId('group-ticket-badge')).toHaveText('Group ticket, admits 2');
			await expect(page.getByText('With E2E Group Friend')).toBeVisible();

			// Cancel the group ticket: the dialog warns that it goes for the whole group.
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

			// API: the one group ticket ended cancelled.
			await expect(async () => {
				const tickets = await ticketsForEvent(buyer, event.id);
				expect(tickets.map((t) => t.status)).toEqual(['cancelled']);
			}).toPass({ timeout: 30_000 });
		} finally {
			await context.close();
		}
	});

	test('one scan checks in the whole group; a second scan says it is already in', async ({
		asOwner
	}) => {
		test.setTimeout(180_000);

		// Check-in opens at check_in_starts_at (default: 1 hour before the start); open it now.
		const [event, buyer] = await Promise.all([
			createTicketedEvent({
				freeTier: false,
				event: {
					max_tickets_per_user: 4,
					check_in_starts_at: new Date(Date.now() - 60 * 60 * 1000).toISOString()
				}
			}),
			createVerifiedUser('GroupScan')
		]);
		await deleteDefaultTier(event.id);
		const tier = await createTicketTier(event.id, { ...GROUP_TIER });
		const ticket = await claimGroupViaApi(buyer, event.id, tier.id, [
			'E2E Scan Holder',
			'E2E Scan Friend'
		]);
		expect(ticket.status).toBe('active');

		const page = asOwner;
		await gotoHydrated(page, `/org/${event.orgSlug}/admin/events/${event.id}/tickets`);
		await waitForClientAuth(page);

		// The admin list shows ONE row for the group: holder as the title, the
		// friend's name under it.
		// visible: the list renders a desktop table AND mobile cards; one layout is hidden.
		await expect(
			page.getByText('With E2E Scan Friend').filter({ visible: true }).first()
		).toBeVisible({ timeout: 15_000 });
		await expect(page.getByText('E2E Scan Holder').filter({ visible: true }).first()).toBeVisible();

		const scan = async () => {
			await page.getByRole('button', { name: 'Scan QR Code to Check In' }).click();
			const scanner = page.getByRole('dialog', { name: 'Scan QR Code' });
			await scanner.getByLabel('Enter ticket code manually').fill(ticket.id);
			await scanner.getByRole('button', { name: 'Check in' }).click();
			const confirm = page.getByRole('dialog', { name: 'Check In Attendee' });
			await expect(confirm).toBeVisible({ timeout: 15_000 });
			return confirm;
		};

		// First scan: the dialog says the whole group checks in.
		const confirm = await scan();
		await expect(confirm.getByTestId('group-ticket-badge')).toHaveText('Group ticket, admits 2');
		await expect(confirm.getByText('Checks in all 2 people')).toBeVisible();
		await confirm.getByRole('button', { name: 'Check In', exact: true }).click();
		await expect(confirm).not.toBeVisible({ timeout: 15_000 });

		// The buyer's one group ticket is checked in.
		await expect(async () => {
			const tickets = await ticketsForEvent(buyer, event.id);
			expect(tickets.map((t) => t.status)).toEqual(['checked_in']);
		}).toPass({ timeout: 30_000 });

		// Second scan of the same code: the group is already in, for both people.
		const again = await scan();
		await expect(
			again.getByText('This group ticket was already checked in (2 people).')
		).toBeVisible();
	});
});

// J6 (#1770) — PAID online group checkout through Stripe test mode. A fixed
// €12.00 tier for a group of two: the price is for the whole group, so the
// cart, the Stripe payment and the ticket all carry €12.00. The per-person
// price (€6.00) or a per-person total (€24.00) fails the test, and so does a
// group that lands as two user-facing tickets.
//
// Requires the Stripe test-mode setup from tests/e2e/README.md (backend
// bootstrapped with CONNECTED_TEST_STRIPE_ID + `stripe listen` forwarder),
// like stripe-online.spec.ts: activation arrives through the webhook.
//
// Isolation: own event on the Stripe-connected default org + throwaway buyer;
// the auto "General Admission" tier is dropped.

const PAID_GROUP_TIER = {
	name: 'Couples Online',
	payment_method: 'online',
	price: '12.00',
	price_type: 'fixed',
	people_per_ticket: 2,
	require_guest_names: true
} as const;

test.describe('J6 group tickets, paid online @p1', () => {
	test('pay one group of 2 on Stripe → ONE active group ticket at the group price', async ({
		browser
	}) => {
		test.setTimeout(300_000);
		requireStripeWebhooks();

		const [event, buyer] = await Promise.all([
			createTicketedEvent({ freeTier: false, event: { max_tickets_per_user: 4 } }),
			createVerifiedUser('GroupPay')
		]);
		await deleteDefaultTier(event.id);
		const tier = await createTicketTier(event.id, { ...PAID_GROUP_TIER });

		const context = await browser.newContext();
		await authenticateContext(context, buyer);
		const page = await context.newPage();
		try {
			await gotoHydrated(page, event.path);
			await waitForClientAuth(page);
			await expect(page.getByText('per group of 2')).toBeVisible({ timeout: 15_000 });

			const stepper = page.getByRole('group', { name: `Number of groups for ${tier.name}` });
			await expect(stepper).toBeVisible();
			const summaryBar = page.getByTestId('cart-summary-bar');
			const sheet = page.getByRole('dialog', { name: 'Checkout' });

			// One group in the cart costs the group price, not the price per person.
			await stepper.getByRole('button', { name: `Add one ${tier.name}` }).click();
			await expect(stepper.locator('span[aria-live="polite"]')).toHaveText('1');
			await expect(summaryBar).toContainText('2 people');
			await expect(summaryBar).toContainText('€12.00');

			// Buy → sheet (a name per person) → Pay Now → Stripe. Idempotent loop:
			// clicks during rerenders are occasionally dropped.
			await expect(async () => {
				if (page.url().includes('checkout.stripe.com')) return;
				if (!(await sheet.isVisible())) {
					if ((await stepper.locator('span[aria-live="polite"]').textContent()) === '0') {
						await stepper.getByRole('button', { name: `Add one ${tier.name}` }).click();
					}
					await summaryBar.getByRole('button', { name: /^(Buy|Claim)$/ }).click();
					await expect(sheet).toBeVisible({ timeout: 8_000 });
				}
				await sheet.getByLabel('Name of the ticket holder (group 1)').fill('E2E Pay Holder');
				await sheet.getByLabel('Name of person 2 (group 1)').fill('E2E Pay Friend');
				await sheet.getByRole('button', { name: 'Pay Now', exact: true }).click();
				await page.waitForURL(/checkout\.stripe\.com/, { timeout: 15_000 });
			}).toPass({ timeout: 90_000 });

			await completeStripeCheckout(page);

			// The webhook activates ONE ticket for the buyer: the group, at the group price.
			await expectWebhookEffect(
				'the group ticket to flip active',
				async () => {
					const tickets = await ticketsForEvent(buyer, event.id);
					expect(tickets).toHaveLength(1);
					expect(tickets[0].status).toBe('active');
				},
				{ timeout: 90_000 }
			);
			const [ticket] = await ticketsForEvent(buyer, event.id);
			expect(ticket.group_size).toBe(2);
			expect(ticket.group_members?.map((p) => p.guest_name)).toEqual(['E2E Pay Friend']);
			// The money: ONE Stripe payment of the group price on the ticket. `price_paid`
			// is set only for PWYC tiers, so read the payment from the admin ticket view.
			const owner = await ApiClient.login(PERSONAS.owner.email, PERSONAS.owner.password);
			const adminTicket = await owner.get<{
				payment?: { amount: string; currency: string; status: string } | null;
			}>(`/api/event-admin/${event.id}/tickets/${ticket.id}`);
			expect(adminTicket.payment?.status).toBe('succeeded');
			expect(adminTicket.payment?.currency).toBe('EUR');
			// €6.00 (price per person) or €24.00 (price × people) fails here.
			expect(Number(adminTicket.payment?.amount)).toBe(12);

			// My tickets: one card with the group badge and the companion's name.
			await expect(async () => {
				await gotoHydrated(page, '/dashboard/tickets');
				await waitForClientAuth(page);
				await expect(page.getByTestId('group-ticket-badge').first()).toBeVisible({
					timeout: 5_000
				});
			}).toPass({ timeout: 45_000 });
			await expect(page.getByTestId('group-ticket-badge')).toHaveCount(1);
			await expect(page.getByTestId('group-ticket-badge')).toHaveText('Group ticket, admits 2');
			await expect(page.getByText('With E2E Pay Friend')).toBeVisible();
		} finally {
			await context.close();
		}
	});
});
