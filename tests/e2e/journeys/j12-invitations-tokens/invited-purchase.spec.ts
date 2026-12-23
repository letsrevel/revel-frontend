import { test, expect } from '../../support/fixtures';
import {
	approveMembershipRequest,
	createOrganization,
	createTicketedEvent,
	createTicketTier,
	createVerifiedUser,
	deleteDefaultTier,
	inviteToEvent,
	requestMembership,
	type CreatedOrg
} from '../../support/factories';
import { pageAs } from '../../support/session';
import {
	expectCanAddTicket,
	expectTicketRefused,
	openEventAs,
	ticketTierCard
} from '../../support/tier-list';

// J12 — "who can buy" rules that depend on a direct invitation, seen by
// signed-in users against the real backend: for each rule one viewer who may
// buy and one who may not. Anonymous refusal is j07, invitation links are
// guest-claim.spec.ts.
//
// Self-arranged (throwaway org, users and event), so it is re-runnable.

const FREE = { payment_method: 'free', price: '0.00' };

async function arrangeEvent(org: CreatedOrg) {
	const event = await createTicketedEvent({
		owner: org.owner,
		orgSlug: org.slug,
		freeTier: false,
		// The model default is 1, which would hide the other tiers' steppers after one add.
		event: { max_tickets_per_user: 10 }
	});
	await deleteDefaultTier(event.id, org.owner);
	return event;
}

test.describe('J12 invited ticket purchase @p1', () => {
	test('an invited tier: the invitee can add it, a stranger cannot', async ({ browser }) => {
		test.setTimeout(180_000);
		const org = await createOrganization({ publicVisibility: true });
		const event = await arrangeEvent(org);
		const tier = await createTicketTier(
			event.id,
			{ name: 'Invitees Entry', ...FREE, purchasable_by: 'invited' },
			org.owner
		);
		const invitee = await createVerifiedUser('Invitee');
		const stranger = await createVerifiedUser('Stranger');
		await inviteToEvent(event.id, [invitee.email], { owner: org.owner });

		const inviteePage = await pageAs(browser, invitee);
		try {
			await openEventAs(inviteePage, event.path);
			await expectCanAddTicket(inviteePage, tier.name);
		} finally {
			await inviteePage.context().close();
		}

		const strangerPage = await pageAs(browser, stranger);
		try {
			await openEventAs(strangerPage, event.path);
			await expectTicketRefused(strangerPage, tier.name);
		} finally {
			await strangerPage.context().close();
		}
	});

	test('an invited-and-members tier: a member and an invitee can add it, others cannot', async ({
		browser
	}) => {
		test.setTimeout(180_000);
		const org = await createOrganization({
			acceptMembershipRequests: true,
			publicVisibility: true
		});
		const event = await arrangeEvent(org);
		const tier = await createTicketTier(
			event.id,
			{ name: 'Circle Entry', ...FREE, purchasable_by: 'invited_and_members' },
			org.owner
		);
		const member = await createVerifiedUser('Member');
		const request = await requestMembership(member, org.slug);
		await approveMembershipRequest(org.owner, org.slug, request.id, org.defaultTierId);
		const invitee = await createVerifiedUser('Invitee');
		const stranger = await createVerifiedUser('Stranger');
		await inviteToEvent(event.id, [invitee.email], { owner: org.owner });

		for (const buyer of [member, invitee]) {
			const page = await pageAs(browser, buyer);
			try {
				await openEventAs(page, event.path);
				await expectCanAddTicket(page, tier.name);
			} finally {
				await page.context().close();
			}
		}

		const strangerPage = await pageAs(browser, stranger);
		try {
			await openEventAs(strangerPage, event.path);
			await expectTicketRefused(strangerPage, tier.name);
		} finally {
			await strangerPage.context().close();
		}
	});

	test('purchase limited to linked invitations: the invitee can add only the linked tier', async ({
		browser
	}) => {
		test.setTimeout(180_000);
		const org = await createOrganization({ publicVisibility: true });
		const event = await arrangeEvent(org);
		const restricted = {
			...FREE,
			purchasable_by: 'invited',
			restrict_purchase_to_linked_invitations: true
		};
		const linked = await createTicketTier(
			event.id,
			{ name: 'Linked Entry', ...restricted },
			org.owner
		);
		const other = await createTicketTier(
			event.id,
			{ name: 'Other Entry', ...restricted },
			org.owner
		);
		const invitee = await createVerifiedUser('LinkedInvitee');
		await inviteToEvent(event.id, [invitee.email], {
			owner: org.owner,
			invitation: { tier_ids: [linked.id] }
		});

		const page = await pageAs(browser, invitee);
		try {
			await openEventAs(page, event.path);
			await expectTicketRefused(page, other.name);
			await expectCanAddTicket(page, linked.name);
		} finally {
			await page.context().close();
		}
	});

	test('a private tier: the invitee sees it and can add it, a stranger does not see it', async ({
		browser
	}) => {
		test.setTimeout(180_000);
		const org = await createOrganization({ publicVisibility: true });
		const event = await arrangeEvent(org);
		const tier = await createTicketTier(
			event.id,
			{ name: 'Hush Entry', ...FREE, visibility: 'private', purchasable_by: 'invited' },
			org.owner
		);
		// The positive signal that the list rendered when the tier above is absent.
		const control = await createTicketTier(event.id, { name: 'Open Control', ...FREE }, org.owner);
		const invitee = await createVerifiedUser('Invitee');
		const stranger = await createVerifiedUser('Stranger');
		await inviteToEvent(event.id, [invitee.email], { owner: org.owner });

		const inviteePage = await pageAs(browser, invitee);
		try {
			await openEventAs(inviteePage, event.path);
			await expectCanAddTicket(inviteePage, tier.name);
		} finally {
			await inviteePage.context().close();
		}

		const strangerPage = await pageAs(browser, stranger);
		try {
			await openEventAs(strangerPage, event.path);
			await expectCanAddTicket(strangerPage, control.name);
			await expect(ticketTierCard(strangerPage, tier.name)).toHaveCount(0);
		} finally {
			await strangerPage.context().close();
		}
	});
});
