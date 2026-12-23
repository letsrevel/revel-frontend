import { test, expect } from '../../support/fixtures';
import {
	addStaff,
	approveMembershipRequest,
	createMembershipTier,
	createOrganization,
	createTicketedEvent,
	createTicketTier,
	createVerifiedUser,
	deleteDefaultTier,
	requestMembership,
	setMemberStatus
} from '../../support/factories';
import { pageAs } from '../../support/session';
import { expectCanAddTicket, expectTicketRefused, openEventAs } from '../../support/tier-list';

// J9 — the owner and staff are exempt from a tier's "who can buy" rule. Neither
// is invited or holds the Gold tier, and the staff member's membership is cancelled, so each tier below
// is open to them only because of their role. An outsider proves the tiers do
// refuse.
//
// Self-arranged (throwaway org, users and event), so it is re-runnable.

test.describe('J9 owner and staff purchase exemption @p2', () => {
	test('the owner and a staff member can add gated tickets, an outsider cannot', async ({
		browser
	}) => {
		test.setTimeout(180_000);
		const org = await createOrganization({
			acceptMembershipRequests: true,
			publicVisibility: true
		});
		const event = await createTicketedEvent({
			owner: org.owner,
			orgSlug: org.slug,
			freeTier: false,
			// The model default is 1, which would hide the second stepper after one add.
			event: { max_tickets_per_user: 10 }
		});
		await deleteDefaultTier(event.id, org.owner);
		const gold = await createMembershipTier(org.owner, org.slug, 'Gold');
		// One entry per rule the owner and staff are exempt from.
		const gatedTiers = [
			{ name: 'Members Entry', rule: { purchasable_by: 'members' } },
			{ name: 'Invitees Entry', rule: { purchasable_by: 'invited' } },
			{
				name: 'Gold Entry',
				rule: { purchasable_by: 'members', restricted_to_membership_tiers_ids: [gold.id] }
			}
		];
		for (const { name, rule } of gatedTiers) {
			await createTicketTier(
				event.id,
				{ name, payment_method: 'free', price: '0.00', ...rule },
				org.owner
			);
		}

		const staff = await createVerifiedUser('Staff');
		const request = await requestMembership(staff, org.slug);
		await approveMembershipRequest(org.owner, org.slug, request.id, org.defaultTierId);
		await addStaff(org.owner, org.slug, staff.email);
		// Staff stay staff without an active membership.
		await setMemberStatus(org.owner, org.slug, staff.email, 'cancelled');
		const outsider = await createVerifiedUser('Outsider');

		for (const buyer of [org.owner, staff]) {
			const page = await pageAs(browser, buyer);
			try {
				await openEventAs(page, event.path);
				for (const { name } of gatedTiers) {
					await expectCanAddTicket(page, name);
				}
			} finally {
				await page.context().close();
			}
		}

		const outsiderPage = await pageAs(browser, outsider);
		try {
			await openEventAs(outsiderPage, event.path);
			for (const { name } of gatedTiers) {
				await expectTicketRefused(outsiderPage, name);
			}
			await expect(outsiderPage.getByText('Requires membership: Gold').first()).toBeVisible();
		} finally {
			await outsiderPage.context().close();
		}
	});
});
