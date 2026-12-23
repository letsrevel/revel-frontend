import { expect, type Locator, type Page } from '@playwright/test';
import {
	createTicketedEvent,
	deleteDefaultTier,
	type CreatedEvent,
	type CreatedOrg
} from './factories';
import { gotoHydrated, waitForClientAuth } from './navigation';

// The buyer's tier list on the event page: one card per ticket tier. Scoped to
// the inline list, because the "Get tickets" dialog renders the same cards.

/**
 * An event of `org` without tiers. The per-person limit is 10: the model default
 * of 1 would hide the other tiers' steppers after one add.
 */
export async function createEventWithoutTiers(org: CreatedOrg): Promise<CreatedEvent> {
	const event = await createTicketedEvent({
		owner: org.owner,
		orgSlug: org.slug,
		freeTier: false,
		event: { max_tickets_per_user: 10 }
	});
	await deleteDefaultTier(event.id, org.owner);
	return event;
}

/** Open an event page as a signed-in viewer and wait for the client auth. */
export async function openEventAs(page: Page, path: string): Promise<void> {
	await gotoHydrated(page, path);
	await waitForClientAuth(page);
}

/** The inline card of one ticket tier. */
export function ticketTierCard(page: Page, tierName: string): Locator {
	return page
		.locator('section[aria-labelledby="ticket-tiers"] div.bg-card')
		.filter({ has: page.getByRole('heading', { name: tierName, exact: true }) });
}

/** The viewer may buy: adding one ticket works. */
export async function expectCanAddTicket(page: Page, tierName: string): Promise<void> {
	const card = ticketTierCard(page, tierName);
	const add = card.getByRole('button', { name: `Add one ${tierName}` });
	await expect(add).toBeEnabled({ timeout: 15_000 });
	await add.click();
	await expect(
		card.getByRole('group', { name: `Quantity for ${tierName}` }).locator('[aria-live="polite"]')
	).toHaveText('1');
}

/** The viewer may not buy: a disabled button says why and there is no stepper. */
export async function expectTicketRefused(
	page: Page,
	tierName: string,
	buttonName = 'Not Eligible',
	reason?: string | RegExp
): Promise<void> {
	const card = ticketTierCard(page, tierName);
	const button = card.getByRole('button', { name: buttonName, exact: true });
	await expect(button).toBeVisible({ timeout: 15_000 });
	await expect(button).toBeDisabled();
	if (reason) await expect(card.getByText(reason)).toBeVisible();
	await expect(card.getByRole('group', { name: `Quantity for ${tierName}` })).toHaveCount(0);
}
