import type { Page } from '@playwright/test';
import { test } from '../../support/fixtures';
import {
	createOrganization,
	createTicketedEvent,
	createTicketTier,
	createVerifiedUser,
	deleteDefaultTier
} from '../../support/factories';
import { gotoHydrated } from '../../support/navigation';
import { pageAs } from '../../support/session';
import { expectCanAddTicket, expectTicketRefused, openEventAs } from '../../support/tier-list';

// J6 — a tier outside its sales window, or with paused sales, shows its own
// reason and no quantity stepper; an open tier beside it can be added. The
// signed-out guest is checked too: the anonymous tier list does not apply the
// sales window on the server, so the card must.
//
// Self-arranged (throwaway org, user and event), so it is re-runnable.

const DAY_MS = 24 * 60 * 60 * 1000;
const daysFromNow = (days: number) => new Date(Date.now() + days * DAY_MS).toISOString();

const OPEN_TIER = 'Open Entry';

async function expectSalesStates(page: Page): Promise<void> {
	await expectTicketRefused(page, 'Past Entry', 'Not Available', 'Sales ended');
	await expectTicketRefused(page, 'Future Entry', 'Not Available', /^Sales start /);
	// The button itself carries the reason.
	await expectTicketRefused(page, 'Halted Entry', 'Sales paused');

	await expectCanAddTicket(page, OPEN_TIER);
}

test.describe('J6 sales window and paused sales @p2', () => {
	test('closed tiers show their reason and the open tier can be added, signed in or not', async ({
		browser,
		page
	}) => {
		test.setTimeout(180_000);
		const org = await createOrganization({ publicVisibility: true });
		const event = await createTicketedEvent({
			owner: org.owner,
			orgSlug: org.slug,
			freeTier: false,
			event: { can_attend_without_login: true }
		});
		await deleteDefaultTier(event.id, org.owner);
		const tiers = [
			{ name: 'Past Entry', sales_start_at: daysFromNow(-2), sales_end_at: daysFromNow(-1) },
			// Sales cannot start after the event does (7 days from now).
			{ name: 'Future Entry', sales_start_at: daysFromNow(2), sales_end_at: daysFromNow(5) },
			{ name: 'Halted Entry', sales_paused: true },
			{ name: OPEN_TIER }
		];
		for (const tier of tiers) {
			await createTicketTier(
				event.id,
				{ payment_method: 'free', price: '0.00', ...tier },
				org.owner
			);
		}
		const buyer = await createVerifiedUser('Buyer');

		const buyerPage = await pageAs(browser, buyer);
		try {
			await openEventAs(buyerPage, event.path);
			await expectSalesStates(buyerPage);
		} finally {
			await buyerPage.context().close();
		}

		// Signed-out guest.
		await gotoHydrated(page, event.path);
		await expectSalesStates(page);
	});
});
