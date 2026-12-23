import { test, expect } from '../../support/fixtures';
import {
	approveMembershipRequest,
	createMembershipTier,
	createOrganization,
	createTicketedEvent,
	createTicketTier,
	createVerifiedUser,
	requestMembership
} from '../../support/factories';
import { waitForClientAuth } from '../../support/navigation';
import { pageAs } from '../../support/session';

// J4 — a ticket tier limited to a membership tier: the holder of that tier can
// pick it. The event page once did not hand the viewer's tier to the tier list,
// so every holder was refused.
//
// Self-arranged (throwaway org, tier, member and event), so it is re-runnable.

test.describe('J4 membership-tier-limited ticket @p1', () => {
	test('a holder of the membership tier can pick the ticket', async ({ browser }) => {
		const org = await createOrganization({
			acceptMembershipRequests: true,
			publicVisibility: true
		});
		const gold = await createMembershipTier(org.owner, org.slug, 'Gold');
		const member = await createVerifiedUser('GoldMember');
		const request = await requestMembership(member, org.slug);
		await approveMembershipRequest(org.owner, org.slug, request.id, gold.id);

		const event = await createTicketedEvent({
			owner: org.owner,
			orgSlug: org.slug,
			freeTier: false
		});
		const tier = await createTicketTier(
			event.id,
			{
				name: 'Gold Entry',
				payment_method: 'free',
				price: '0.00',
				purchasable_by: 'members',
				restricted_to_membership_tiers_ids: [gold.id]
			},
			org.owner
		);

		const page = await pageAs(browser, member);
		await page.goto(event.path);
		await waitForClientAuth(page);

		const add = page.getByRole('button', { name: `Add one ${tier.name}` });
		await expect(add).toBeEnabled();
		await expect(page.getByText('Requires membership: Gold')).toBeHidden();
		await add.click();
		await expect(page.getByRole('button', { name: `Remove one ${tier.name}` })).toBeEnabled();

		await page.context().close();
	});
});
