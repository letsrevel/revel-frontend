import { test, expect } from '../../support/fixtures';
import {
	approveMembershipRequest,
	createMembershipTier,
	createOrganization,
	createTicketedEvent,
	createTicketTier,
	createVerifiedUser,
	deleteDefaultTier,
	requestMembership,
	setMemberStatus,
	type CreatedOrg,
	type ThrowawayUser
} from '../../support/factories';
import { pageAs } from '../../support/session';
import {
	expectCanAddTicket,
	expectTicketRefused,
	openEventAs,
	ticketTierCard
} from '../../support/tier-list';

// J4 — "who can buy" rules that depend on membership, against the real backend:
// for each rule one viewer who may buy and one who may not. The holder of a
// restricted membership tier is covered by restricted-tier-holder.spec.ts.
//
// Self-arranged (throwaway org, users and event), so it is re-runnable.

const FREE = { payment_method: 'free', price: '0.00' };

async function arrangeOrg(): Promise<CreatedOrg> {
	return createOrganization({ acceptMembershipRequests: true, publicVisibility: true });
}

/** An event of `org` with no default tier and no per-person cap of 1 (the model default). */
async function arrangeEvent(org: CreatedOrg) {
	const event = await createTicketedEvent({
		owner: org.owner,
		orgSlug: org.slug,
		freeTier: false,
		event: { max_tickets_per_user: 10 }
	});
	await deleteDefaultTier(event.id, org.owner);
	return event;
}

async function createMember(
	org: CreatedOrg,
	label: string,
	membershipTierId: string
): Promise<ThrowawayUser> {
	const user = await createVerifiedUser(label);
	const request = await requestMembership(user, org.slug);
	await approveMembershipRequest(org.owner, org.slug, request.id, membershipTierId);
	return user;
}

test.describe('J4 member-only ticket purchase @p1', () => {
	test('a members tier: an active member can add it, a non-member cannot', async ({ browser }) => {
		test.setTimeout(180_000);
		const org = await arrangeOrg();
		const event = await arrangeEvent(org);
		const tier = await createTicketTier(
			event.id,
			{ name: 'Members Entry', ...FREE, purchasable_by: 'members' },
			org.owner
		);
		const member = await createMember(org, 'Member', org.defaultTierId);
		const outsider = await createVerifiedUser('Outsider');

		const memberPage = await pageAs(browser, member);
		try {
			await openEventAs(memberPage, event.path);
			await expectCanAddTicket(memberPage, tier.name);
		} finally {
			await memberPage.context().close();
		}

		const outsiderPage = await pageAs(browser, outsider);
		try {
			await openEventAs(outsiderPage, event.path);
			await expectTicketRefused(outsiderPage, tier.name, 'Not Eligible');
		} finally {
			await outsiderPage.context().close();
		}
	});

	test('a non-members tier that excludes Gold: Silver can add it, Gold cannot', async ({
		browser
	}) => {
		test.setTimeout(180_000);
		const org = await arrangeOrg();
		const gold = await createMembershipTier(org.owner, org.slug, 'Gold');
		const silver = await createMembershipTier(org.owner, org.slug, 'Silver');
		const event = await arrangeEvent(org);
		const tier = await createTicketTier(
			event.id,
			{
				name: 'Not For Gold',
				...FREE,
				purchasable_by: 'non_members',
				excluded_membership_tiers_ids: [gold.id]
			},
			org.owner
		);
		const goldMember = await createMember(org, 'GoldMember', gold.id);
		const silverMember = await createMember(org, 'SilverMember', silver.id);

		const goldPage = await pageAs(browser, goldMember);
		try {
			await openEventAs(goldPage, event.path);
			await expectTicketRefused(goldPage, tier.name, 'Not available to members');
			await expect(
				ticketTierCard(goldPage, tier.name).getByText(
					"This tier isn't available to members. Choose another tier."
				)
			).toBeVisible();
		} finally {
			await goldPage.context().close();
		}

		const silverPage = await pageAs(browser, silverMember);
		try {
			await openEventAs(silverPage, event.path);
			await expectCanAddTicket(silverPage, tier.name);
		} finally {
			await silverPage.context().close();
		}
	});

	test('a tier limited to Gold: a Silver member is told it requires Gold', async ({ browser }) => {
		test.setTimeout(180_000);
		const org = await arrangeOrg();
		const gold = await createMembershipTier(org.owner, org.slug, 'Gold');
		const silver = await createMembershipTier(org.owner, org.slug, 'Silver');
		const event = await arrangeEvent(org);
		const tier = await createTicketTier(
			event.id,
			{
				name: 'Gold Only',
				...FREE,
				purchasable_by: 'members',
				restricted_to_membership_tiers_ids: [gold.id]
			},
			org.owner
		);
		const silverMember = await createMember(org, 'SilverMember', silver.id);

		const page = await pageAs(browser, silverMember);
		try {
			await openEventAs(page, event.path);
			await expectTicketRefused(page, tier.name, 'Not Eligible');
			await expect(
				ticketTierCard(page, tier.name).getByText('Requires membership: Gold')
			).toBeVisible();
		} finally {
			await page.context().close();
		}
	});

	test('a members-only tier: paused members see it but cannot add it, cancelled members do not see it', async ({
		browser
	}) => {
		test.setTimeout(180_000);
		const org = await arrangeOrg();
		const event = await arrangeEvent(org);
		const tier = await createTicketTier(
			event.id,
			{ name: 'Inner Members', ...FREE, visibility: 'members-only', purchasable_by: 'members' },
			org.owner
		);
		// The positive signal that the list rendered when the tier above is absent.
		const control = await createTicketTier(event.id, { name: 'Open Control', ...FREE }, org.owner);
		const member = await createMember(org, 'StatusMember', org.defaultTierId);

		const page = await pageAs(browser, member);
		try {
			await openEventAs(page, event.path);
			await expectCanAddTicket(page, tier.name);

			await setMemberStatus(org.owner, org.slug, member.email, 'paused');
			await openEventAs(page, event.path);
			await expectTicketRefused(page, tier.name, 'Not Eligible');

			await setMemberStatus(org.owner, org.slug, member.email, 'cancelled');
			await openEventAs(page, event.path);
			await expectCanAddTicket(page, control.name);
			await expect(ticketTierCard(page, tier.name)).toHaveCount(0);
		} finally {
			await page.context().close();
		}
	});
});
