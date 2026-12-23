import { render, screen } from '@testing-library/svelte';
import { QueryClient } from '@tanstack/svelte-query';
import { describe, it, expect, vi } from 'vitest';
import QueryClientTestWrapper from '$lib/test-utils/QueryClientTestWrapper.svelte';
import * as m from '$lib/paraglide/messages.js';
import Page from './+page.svelte';

// The hand-over under test is page data -> TicketTierList -> TierCard. The sections
// around the tier list are irrelevant and need much more data, so they are stubbed.
const stub = vi.hoisted(() => () => ({ default: () => undefined }));
vi.mock('$app/state', () => ({
	page: { url: new URL('https://revel.test/events/org/gig'), data: {}, params: {} }
}));
vi.mock('$lib/components/events/EventGuestSignInPrompt.svelte', stub);
vi.mock('$lib/components/events/EventHeader.svelte', stub);
vi.mock('$lib/components/events/EventDetails.svelte', stub);
vi.mock('$lib/components/events/EventActionSidebar.svelte', stub);
vi.mock('./EventSideCards.svelte', stub);
vi.mock('$lib/components/events/EventPageNav.svelte', stub);
vi.mock('$lib/components/events/EventResources.svelte', stub);
vi.mock('$lib/components/events/EventSchedule.svelte', stub);
vi.mock('$lib/components/events/EventTagsSection.svelte', stub);
vi.mock('$lib/components/events/PotluckSection.svelte', stub);
vi.mock('$lib/components/events/DietarySummary.svelte', stub);
vi.mock('$lib/components/faq/FaqSection.svelte', stub);
vi.mock('$lib/components/announcements/EventAnnouncements.svelte', stub);
vi.mock('$lib/components/series-passes/EventSeriesPassOffers.svelte', stub);
vi.mock('$lib/components/events/EventPurchaseDialogs.svelte', stub);
vi.mock('$lib/seo', () => ({ SeoHead: () => undefined }));

const GOLD = { id: 'gold', name: 'Gold' };
const SILVER = { id: 'silver', name: 'Silver' };

const event = {
	id: 'event-1',
	slug: 'gig',
	name: 'Gig',
	organization: { id: 'org-1', slug: 'org', name: 'Org' },
	requires_ticket: true,
	can_attend_without_login: false,
	potluck_open: false,
	visibility_settings: null,
	compliance: null,
	timezone: 'UTC',
	faq: []
};

const tier = {
	id: 'tier-1',
	event_id: 'event-1',
	name: 'Gold Entry',
	description: null,
	price: '0',
	currency: 'EUR',
	payment_method: 'free',
	price_type: 'fixed',
	total_available: null,
	can_purchase: true,
	restricted_to_membership_tiers: [GOLD]
};

function renderPage(
	viewer: { isAuthenticated: boolean; membershipTier: unknown },
	canPurchase = true
) {
	render(QueryClientTestWrapper, {
		props: {
			client: new QueryClient(),
			component: Page as never,
			componentProps: {
				data: {
					event,
					ticketTiers: [{ ...tier, can_purchase: canPurchase }],
					userStatus: null,
					userPermissions: null,
					potluckItems: [],
					resources: [],
					eventTokenDetails: null,
					seriesFaq: [],
					organizationFaq: [],
					isOwner: false,
					isStaff: false,
					turnstileSiteKey: null,
					...viewer
				}
			}
		}
	});
}

const requiresGold = () =>
	screen.queryByText(m['tierCardAdmin.requiresMembership']({ tiers: 'Gold' }));
const notEligible = () => screen.queryByRole('button', { name: m['tierCardAdmin.notEligible']() });
const addTicket = () =>
	screen.queryByRole('button', {
		name: m['cart.addOne']({ tierName: tier.name })
	});

describe('event page: ticket limited to a membership tier', () => {
	it('lets a holder of the tier pick the ticket', () => {
		renderPage({ isAuthenticated: true, membershipTier: GOLD });
		expect(addTicket()).toBeEnabled();
		expect(requiresGold()).not.toBeInTheDocument();
	});

	it('tells a member of another tier which membership is required', () => {
		renderPage({ isAuthenticated: true, membershipTier: SILVER }, false);
		expect(requiresGold()).toBeInTheDocument();
		expect(notEligible()).toBeDisabled();
		expect(addTicket()).not.toBeInTheDocument();
	});

	it('tells a non-member which membership is required', () => {
		renderPage({ isAuthenticated: true, membershipTier: null }, false);
		expect(requiresGold()).toBeInTheDocument();
		expect(addTicket()).not.toBeInTheDocument();
	});

	// A paused or cancelled member keeps the tier on the permissions payload; the
	// listing's can_purchase (active members only) must still close the card.
	it('keeps the card closed for a holder the listing refuses', () => {
		renderPage({ isAuthenticated: true, membershipTier: GOLD }, false);
		expect(notEligible()).toBeDisabled();
		expect(addTicket()).not.toBeInTheDocument();
	});

	it('asks a signed-out visitor to sign in', () => {
		renderPage({ isAuthenticated: false, membershipTier: null }, false);
		expect(screen.getByText(m['tierCardAdmin.signInToCheck']())).toBeInTheDocument();
		expect(addTicket()).not.toBeInTheDocument();
	});
});
