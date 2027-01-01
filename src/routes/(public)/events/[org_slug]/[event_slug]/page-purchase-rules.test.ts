/**
 * Who can buy a ticket, from API answer to button: each case runs the real `load`
 * against a mocked API and renders the real page with exactly what `load` returned.
 * `can_purchase` is written as the backend would answer it for that viewer
 * (get_eligible_tiers / anonymous_can_purchase). The backend leaves out tiers the viewer
 * cannot see; only E2E can prove that (j04 member-only-purchase, j12 invited-purchase).
 */
import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { tick } from 'svelte';
import { QueryClient } from '@tanstack/svelte-query';
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import QueryClientTestWrapper from '$lib/test-utils/QueryClientTestWrapper.svelte';
import * as m from '$lib/paraglide/messages.js';
import { formatDate } from '$lib/utils/date';
import { writeTierMapPref } from '$lib/components/tickets/seat-view-toggle';
import type {
	EventUserEligibility,
	EventUserStatusResponse,
	MembershipTierSchema,
	OrganizationPermissionsSchema,
	TicketTierSchema,
	UserTicketSchema
} from '$lib/api/generated/types.gen';
import { load } from './+page.server';
import Page from './+page.svelte';

const api = vi.hoisted(() => ({
	eventpublicdetailsGetEventBySlugs: vi.fn(),
	eventpublicattendanceGetMyEventStatus: vi.fn(),
	potluckListPotluckItems: vi.fn(),
	permissionMyPermissions: vi.fn(),
	eventpublicdetailsListResources: vi.fn(),
	eventpublicticketsListTiers: vi.fn(),
	eventpublicdiscoveryGetEventTokenDetails: vi.fn(),
	userpreferencesGetGeneralPreferences: vi.fn(),
	eventpublicguestquestionnaireListGuestQuestionnaires: vi.fn()
}));
vi.mock('$lib/api', async (importOriginal) => ({
	...(await importOriginal<typeof import('$lib/api')>()),
	...api
}));
// The guest questionnaires of the event are loaded with this module directly.
vi.mock('$lib/api/client', async (importOriginal) => ({
	...(await importOriginal<typeof import('$lib/api/client')>()),
	...api
}));
vi.mock('$lib/server/logger', () => ({
	log: { warning: vi.fn(), error: vi.fn(), debug: vi.fn(), info: vi.fn() }
}));
vi.mock('$lib/server/features', () => ({ getTurnstileSiteKey: vi.fn(async () => null) }));
vi.mock('$lib/server/faq', () => ({
	startEventParentFaqs: vi.fn(() => ({ seriesFaq: [], organizationFaq: [] }))
}));
vi.mock('$lib/server/tenant-canonical', () => ({
	canonicalTenantRedirect: vi.fn(),
	serverLinkContext: vi.fn()
}));
vi.mock('$lib/seo/server', () => ({ resolveLang: vi.fn(() => 'en') }));
vi.mock('$lib/seo', () => ({ buildSeo: vi.fn(() => ({})), SeoHead: () => undefined }));
vi.mock('$app/state', () => ({
	page: { url: new URL('https://revel.test/events/org/gig'), data: {}, params: {} }
}));
// These need much more data. The sidebar and the purchase dialogs also offer tickets;
// this file covers only the inline tier list.
const stub = vi.hoisted(() => () => ({ default: () => undefined }));
vi.mock('$lib/components/events/EventGuestSignInPrompt.svelte', stub);
vi.mock('$lib/components/events/EventHeader.svelte', stub);
vi.mock('$lib/components/events/EventDetails.svelte', stub);
const actionSidebar = vi.hoisted(() => vi.fn());
vi.mock('$lib/components/events/EventActionSidebar.svelte', () => ({ default: actionSidebar }));
vi.mock('./EventSideCards.svelte', stub);
const eventPageNav = vi.hoisted(() => vi.fn());
vi.mock('$lib/components/events/EventPageNav.svelte', () => ({ default: eventPageNav }));
vi.mock('$lib/components/events/EventResources.svelte', stub);
const eventSchedule = vi.hoisted(() => vi.fn());
vi.mock('$lib/components/events/EventSchedule.svelte', () => ({ default: eventSchedule }));
vi.mock('$lib/components/events/EventTagsSection.svelte', stub);
vi.mock('$lib/components/events/PotluckSection.svelte', stub);
vi.mock('$lib/components/events/DietarySummary.svelte', stub);
vi.mock('$lib/components/faq/FaqSection.svelte', stub);
vi.mock('$lib/components/announcements/EventAnnouncements.svelte', stub);
const purchaseDialogs = vi.hoisted(() => vi.fn());
vi.mock('$lib/components/events/EventPurchaseDialogs.svelte', () => ({ default: purchaseDialogs }));

const GOLD: MembershipTierSchema = { id: 'gold', name: 'Gold', kind: 'free' };
const SILVER: MembershipTierSchema = { id: 'silver', name: 'Silver', kind: 'free' };

function tier(name: string, extra: Partial<TicketTierSchema> = {}): TicketTierSchema {
	return {
		id: name,
		event_id: 'event-1',
		name,
		price: '0',
		currency: 'EUR',
		payment_method: 'free',
		price_type: 'fixed',
		visibility: 'public',
		purchasable_by: 'public',
		total_available: null,
		groups_available: null,
		seat_assignment_mode: 'none',
		can_purchase: true,
		...extra
	} as TicketTierSchema;
}
const no = (name: string, extra: Partial<TicketTierSchema> = {}) =>
	tier(name, { ...extra, can_purchase: false });

interface Viewer {
	signedIn?: boolean;
	member?: { status: 'active' | 'paused' | 'cancelled'; tier?: MembershipTierSchema };
	role?: 'owner' | 'staff';
	/** Invitation link (`?et=`). */
	token?: string;
	/** my-status; a signed-in person without a ticket gets the eligibility shape. */
	status?: EventUserStatusResponse | EventUserEligibility;
}
const guest: Viewer = {};
const user: Viewer = { signedIn: true };
const linkHolder: Viewer = { token: 'link-1' };
const member = (
	tierOf: MembershipTierSchema = SILVER,
	status: 'active' | 'paused' | 'cancelled' = 'active'
): Viewer => ({ signedIn: true, member: { status, tier: tierOf } });

let eventExtra: Record<string, unknown> = {};

interface Scene {
	viewer: Viewer;
	tiers: TicketTierSchema[];
	guestCheckout?: boolean;
}

function permissions({ member: membership, role }: Viewer): OrganizationPermissionsSchema {
	return {
		memberships: membership
			? { 'org-1': { ...membership, member_since: '2026-01-01', created_at: '2026-01-01' } }
			: {},
		organization_permissions: role
			? { 'org-1': role === 'owner' ? 'owner' : ({ default: {} } as never) }
			: {}
	};
}

function mockApi({ viewer, tiers, guestCheckout = false }: Scene): void {
	const expected: Record<string, string> = {
		...(viewer.signedIn ? { Authorization: 'Bearer jwt' } : {}),
		...(viewer.token ? { 'X-Event-Token': viewer.token } : {})
	};
	// The API answers for this viewer only when the request says who the viewer is.
	const asViewer = <T>(data: T, otherwise: T) =>
		vi.fn(async ({ headers }: { headers: Record<string, string> }) => ({
			data: JSON.stringify(headers) === JSON.stringify(expected) ? data : otherwise
		}));
	api.eventpublicdetailsGetEventBySlugs.mockResolvedValue({
		data: {
			id: 'event-1',
			slug: 'gig',
			name: 'Gig',
			organization: { id: 'org-1', slug: 'org', name: 'Org' },
			requires_ticket: true,
			can_attend_without_login: guestCheckout,
			potluck_open: false,
			timezone: 'UTC',
			faq: [],
			...eventExtra
		},
		response: new Response(null, { status: 200 })
	});
	api.eventpublicticketsListTiers.mockImplementation(asViewer(tiers, []));
	api.eventpublicattendanceGetMyEventStatus.mockImplementation(
		asViewer<unknown>(viewer.status ?? { allowed: true, event_id: 'event-1' }, null)
	);
	api.permissionMyPermissions.mockImplementation(
		asViewer<OrganizationPermissionsSchema | null>(permissions(viewer), null)
	);
	api.potluckListPotluckItems.mockResolvedValue({ data: [] });
	api.eventpublicdetailsListResources.mockResolvedValue({ data: { results: [] } });
	api.userpreferencesGetGeneralPreferences.mockResolvedValue({ data: {} });
	api.eventpublicdiscoveryGetEventTokenDetails.mockResolvedValue({
		data: { id: viewer.token, event: 'event-1', grants_invitation: true, ticket_tiers: [] }
	});
}

async function visit(scene: Scene): Promise<void> {
	mockApi(scene);
	const query = scene.viewer.token ? `?et=${scene.viewer.token}` : '';
	const url = new URL(`https://revel.test/events/org/gig${query}`);
	const data = await load({
		params: { org_slug: 'org', event_slug: 'gig' },
		locals: { user: scene.viewer.signedIn ? { accessToken: 'jwt' } : null, tenant: null },
		fetch: vi.fn(),
		url,
		request: new Request(url),
		setHeaders: vi.fn(),
		cookies: { get: () => undefined }
	} as unknown as Parameters<typeof load>[0]);
	render(QueryClientTestWrapper, {
		props: { client: new QueryClient(), component: Page as never, componentProps: { data } }
	});
}

const button = (name: string) => screen.queryByRole('button', { name });
const addButton = (tierName: string) => button(m['cart.addOne']({ tierName }));
const mapButton = () => button(m['venueOverview.viewMap']());

async function expectCanBuy(tierName: string): Promise<void> {
	expect(addButton(tierName)).toBeEnabled();
	await userEvent.click(screen.getByRole('button', { name: m['cart.addOne']({ tierName }) }));
	expect(button(m['cart.removeOne']({ tierName }))).toBeEnabled();
}

function expectRefused(tierName: string, label: string, texts: string[] = []): void {
	expect(screen.getAllByText(tierName)).not.toHaveLength(0); // also on MyTicket
	expect(button(label)).toBeDisabled();
	for (const text of texts) expect(screen.getByText(text)).toBeInTheDocument();
	expect(addButton(tierName)).not.toBeInTheDocument();
}

const notEligible = () => m['tierCardAdmin.notEligible']();
const notAvailable = () => m['tierCardAdmin.notAvailable']();

const membersTier = { purchasable_by: 'members' };
const invitedTier = { purchasable_by: 'invited' };
const eitherTier = { purchasable_by: 'invited_and_members' };
const nonMembersTier = { purchasable_by: 'non_members' };
const linkedOnly = { purchasable_by: 'invited', restrict_purchase_to_linked_invitations: true };
const exceptGold = { ...nonMembersTier, excluded_membership_tiers: [GOLD] };
const goldOnly = { purchasable_by: 'members', restricted_to_membership_tiers: [GOLD] };
const membersOnly = { visibility: 'members-only', purchasable_by: 'members' } as const;
const privateTier = { visibility: 'private', purchasable_by: 'invited' } as const;
const staffOnly = { visibility: 'staff-only' } as const;
const past = '2020-01-01T12:00:00Z';
const future = '2099-01-01T12:00:00Z';

beforeEach(() => {
	vi.stubGlobal(
		'fetch',
		vi.fn(() => Promise.reject(new Error('network')))
	);
});
afterEach(() => {
	sessionStorage.clear();
	expect(fetch).not.toHaveBeenCalled();
	vi.unstubAllGlobals();
});

describe('event page purchase rules: may buy', () => {
	it.each<[string, Viewer, TicketTierSchema, boolean?]>([
		['1 public tier, signed-in stranger', user, tier('Entry')],
		['2 members tier, member', member(), tier('Entry', membersTier)],
		['3 invited tier, invitee', user, tier('Entry', invitedTier)],
		['4 invited_and_members, member', member(), tier('Entry', eitherTier)],
		['4 invited_and_members, invitee', user, tier('Entry', eitherTier)],
		['5 non_members tier, non-member', user, tier('Entry', nonMembersTier)],
		['6 non_members except Gold, Silver member', member(SILVER), tier('Entry', exceptGold)],
		['7 Gold-only tier, Gold member', member(GOLD), tier('Entry', goldOnly)],
		[
			'7 Gold-only tier, Gold member, listing does not say can_purchase',
			member(GOLD),
			tier('Entry', { ...goldOnly, can_purchase: undefined })
		],
		['8 linked invitations only, linked invitee', user, tier('Entry', linkedOnly)],
		['9 members-only visibility, member sees it', member(), tier('Entry', membersOnly)],
		['10 private visibility, invitee sees it', user, tier('Entry', privateTier)],
		[
			'10 staff-only visibility, owner sees it',
			{ ...user, role: 'owner' },
			tier('Entry', staffOnly)
		],
		['11 active member', member(GOLD), tier('Entry', membersTier)],
		[
			'12 inside the sales window',
			guest,
			tier('Entry', { sales_start_at: past, sales_end_at: future }),
			true
		],
		['15 guest checkout on, public tier', guest, tier('Entry'), true],
		['15 invited tier, guest with a link', linkHolder, tier('Entry', invitedTier), true],
		['17 owner, members tier', { ...user, role: 'owner' }, tier('Entry', membersTier)],
		['17 owner, invited tier', { ...user, role: 'owner' }, tier('Entry', invitedTier)],
		['17 staff, members tier', { ...user, role: 'staff' }, tier('Entry', membersTier)],
		['17 staff, invited tier', { ...user, role: 'staff' }, tier('Entry', invitedTier)],
		['17 owner, Gold-only tier', { ...user, role: 'owner' }, tier('Entry', goldOnly)],
		['17 staff, Gold-only tier', { ...user, role: 'staff' }, tier('Entry', goldOnly)],
		// The permissions answer is cached, so it can lag behind the tier listing.
		['7 Gold just granted, no tier in the permissions yet', user, tier('Entry', goldOnly)],
		['7 Gold just granted, old tier still there', member(SILVER), tier('Entry', goldOnly)]
	])('%s', async (_name, viewer, offered, guestCheckout) => {
		await visit({ viewer, tiers: [offered], guestCheckout });
		await expectCanBuy('Entry');
	});
});

interface Refusal {
	viewer: Viewer;
	tier: TicketTierSchema;
	label?: () => string;
	texts?: () => string[];
	guestCheckout?: boolean;
}
const requiresGold = () => [m['tierCardAdmin.requiresMembership']({ tiers: 'Gold' })];
const membersExcluded = () => m['tierCardAdmin.notAvailableToMembers']();
const paused = () => m['tierCardAdmin.salesPaused']();

describe('event page purchase rules: may not buy', () => {
	it.each<[string, Refusal]>([
		['2 members tier, non-member', { viewer: user, tier: no('Entry', membersTier) }],
		['3 invited tier, stranger', { viewer: user, tier: no('Entry', invitedTier) }],
		['4 invited_and_members, neither', { viewer: user, tier: no('Entry', eitherTier) }],
		[
			'5 non_members tier, member',
			{ viewer: member(), tier: no('Entry', nonMembersTier), label: membersExcluded }
		],
		[
			'6 non_members except Gold, Gold member',
			{ viewer: member(GOLD), tier: no('Entry', exceptGold), label: membersExcluded }
		],
		[
			'7 Gold-only tier, Silver member',
			{ viewer: member(SILVER), tier: no('Entry', goldOnly), texts: requiresGold }
		],
		[
			'7 Gold-only tier, non-member',
			{ viewer: user, tier: no('Entry', goldOnly), texts: requiresGold }
		],
		[
			'7 Gold-only tier, listing does not say can_purchase',
			{
				viewer: member(SILVER),
				tier: tier('Entry', { ...goldOnly, can_purchase: undefined }),
				texts: requiresGold
			}
		],
		[
			'8 linked invitations only, unlinked invitee',
			{ viewer: user, tier: no('Entry', linkedOnly) }
		],
		[
			'11 paused member sees the members-only tier',
			{ viewer: member(GOLD, 'paused'), tier: no('Entry', membersOnly) }
		],
		[
			'11 paused Gold member, Gold-only tier',
			{ viewer: member(GOLD, 'paused'), tier: no('Entry', goldOnly) }
		],
		[
			'11 cancelled member, public members tier',
			{ viewer: member(GOLD, 'cancelled'), tier: no('Entry', membersTier) }
		],
		[
			'12 sales not started (listing still says can_purchase)',
			{
				viewer: guest,
				guestCheckout: true,
				tier: tier('Entry', { sales_start_at: future }),
				label: notAvailable,
				texts: () => [m['tierCard.salesStartOn']({ date: formatDate(future, 'UTC') })]
			}
		],
		[
			'12 sales ended (listing still says can_purchase)',
			{
				viewer: guest,
				guestCheckout: true,
				tier: tier('Entry', { sales_end_at: past }),
				label: notAvailable,
				texts: () => [m['tierCard.salesEnded']()]
			}
		],
		['13 sales paused', { viewer: user, tier: no('Entry', { sales_paused: true }), label: paused }],
		[
			'15 invited tier, guest without a link',
			{ viewer: guest, guestCheckout: true, tier: no('Entry', invitedTier) }
		]
	])('%s', async (_name, refusal) => {
		const { viewer, guestCheckout, label = notEligible, texts = () => [] } = refusal;
		await visit({ viewer, tiers: [refusal.tier], guestCheckout });
		expectRefused('Entry', label(), texts());
		// Signing in is no way out for a person who is signed in.
		if (viewer.signedIn) expect(screen.queryByRole('link', { name: /Gold/ })).toBeNull();
		// Never tell a holder of the tier that the tier is missing.
		if (viewer.member?.tier === GOLD) expect(screen.queryByText(requiresGold()[0])).toBeNull();
	});

	it('event refuses the viewer (questionnaire missing) although the tier is open', async () => {
		const status = {
			allowed: false,
			event_id: 'event-1',
			reason: 'Questionnaire has not been filled.',
			next_step: 'complete_questionnaire'
		} as EventUserEligibility;
		await visit({ viewer: { ...user, status }, tiers: [tier('Entry')] });
		expectRefused('Entry', notEligible());
	});

	it.each([true, false])(
		'7 Gold-only tier, signed-out visitor: the reason links to sign-in (guest checkout %s)',
		async (guestCheckout) => {
			await visit({ viewer: guest, guestCheckout, tiers: [no('Entry', goldOnly)] });
			expectRefused('Entry', notEligible());
			const link = screen.getByRole('link', { name: m['tierCardAdmin.signInToCheck']() });
			expect(link).toHaveAttribute('href', '/login?returnUrl=%2Fevents%2Forg%2Fgig');
			expect(link.closest('.opacity-60')).toBeNull(); // dimmed text fails WCAG AA
		}
	);

	it('15 guest checkout off: a signed-out visitor gets the sign-in link', async () => {
		await visit({ viewer: guest, tiers: [tier('Entry')] });
		expect(screen.getByText('Entry')).toBeInTheDocument();
		expect(
			screen.getByRole('link', { name: m['tierCardAdmin.signInToGetTicket']() })
		).toHaveAttribute('href', expect.stringContaining('returnUrl'));
		expect(addButton('Entry')).not.toBeInTheDocument();
	});
});

describe('event page purchase rules: per-person limit', () => {
	const capped = tier('Capped', { max_tickets_per_user: 1 });
	const holding = (remaining: Record<string, number>, more = true): Viewer => ({
		signedIn: true,
		status: {
			tickets: [
				{
					id: 'ticket-1',
					status: 'active',
					guest_name: 'Sam',
					tier: capped,
					created_at: past,
					compliance_lines: []
				} as unknown as UserTicketSchema
			],
			can_purchase_more: more,
			remaining_tickets: Object.entries(remaining).map(([tier_id, left]) => ({
				tier_id,
				remaining: left,
				sold_out: false,
				can_purchase: true
			}))
		}
	});

	it('14 quota left: a holder can add another ticket', async () => {
		await visit({ viewer: holding({ Capped: 2 }), tiers: [capped] });
		await expectCanBuy('Capped');
	});

	it('14 tier quota used up: "limit reached" on that card only', async () => {
		await visit({ viewer: holding({ Capped: 0, Open: 3 }), tiers: [capped, tier('Open')] });
		expectRefused('Capped', m['tierCardAdmin.limitReached'](), [
			m['tierCardAdmin.limitReachedDetail']()
		]);
		await expectCanBuy('Open');
	});

	it('14 event limit: tickets of one tier use up the budget of the others', async () => {
		const status = { allowed: true, event_id: 'event-1', event_remaining: 1 };
		await visit({ viewer: { ...user, status }, tiers: [tier('Entry'), tier('Other')] });
		expect(addButton('Other')).toBeEnabled();
		await expectCanBuy('Entry');
		expect(screen.getByText(m['cart.eventLimitReached']())).toBeInTheDocument();
		expect(addButton('Other')).not.toBeInTheDocument();
	});

	it('14 nothing left to buy: the tier list is hidden', async () => {
		await visit({ viewer: holding({ Capped: 0 }, false), tiers: [capped] });
		expect(
			screen.getByRole('region', { name: m['eventPageNav.yourTicket']() })
		).toBeInTheDocument();
		expect(
			screen.queryByRole('heading', { name: m['ticketTierList.ticketOptions']() })
		).not.toBeInTheDocument();
		expect(addButton('Capped')).not.toBeInTheDocument();
	});
});

describe('event page ticket of another person (#1611)', () => {
	beforeEach(() => eventPageNav.mockClear());

	it('names the ticket region and its page nav link alike, without the name of the person', async () => {
		const status = {
			tickets: [
				{
					id: 'ticket-1',
					status: 'active',
					tier: tier('Entry'),
					created_at: past,
					compliance_lines: [],
					day_member: { state: 'waiting', full_name: 'Kim Person' }
				} as unknown as UserTicketSchema
			],
			can_purchase_more: false,
			remaining_tickets: []
		};
		await visit({ viewer: { ...user, status }, tiers: [tier('Entry')] });

		const name = m['dayMember.ticketForOther']();
		expect(screen.getByRole('region', { name })).toBeInTheDocument();
		const props = eventPageNav.mock.calls[0][1] as { myTicketLabel?: string };
		expect(props.myTicketLabel).toBe(name);
	});
});

describe('event page purchase rules: seating map (18)', () => {
	const sector = { id: 'sector-1', name: 'Floor', kind: 'standing' as const };
	const seated = (extra: Partial<TicketTierSchema> = {}) =>
		tier('Floor', { ...membersTier, sector, ...extra });

	it('offers the map to a viewer who may buy the sector tier', async () => {
		await visit({ viewer: member(), tiers: [seated()] });
		expect(mapButton()).toBeEnabled();
		await expectCanBuy('Floor');
	});

	it('does not offer the map to a refused viewer', async () => {
		await visit({ viewer: user, tiers: [seated({ can_purchase: false })] });
		expectRefused('Floor', notEligible());
		expect(mapButton()).not.toBeInTheDocument();
	});

	const refusedByEvent: EventUserEligibility = {
		allowed: false,
		event_id: 'event-1',
		next_step: 'complete_questionnaire'
	};
	const mapDialog = () =>
		purchaseDialogs.mock.calls.at(-1)?.[1] as {
			hasSeatingMap: boolean;
			showVenueOverview: boolean;
		};

	// The map opens by itself when the viewer used it earlier in the session (#679).
	it('neither offers nor opens the map while the event refuses the viewer (#1574)', async () => {
		writeTierMapPref();
		await visit({ viewer: { ...member(), status: refusedByEvent }, tiers: [seated()] });
		await tick(); // let `onMount` run
		expect(button(notEligible())).toBeDisabled();
		expect(mapButton()).not.toBeInTheDocument();
		expect(mapDialog().hasSeatingMap).toBe(false);
		expect(mapDialog().showVenueOverview).toBe(false);
	});

	const holder: EventUserStatusResponse = {
		tickets: [{ id: 'ticket-1', status: 'active', tier: seated() } as unknown as UserTicketSchema],
		can_purchase_more: true,
		remaining_tickets: [{ tier_id: 'Floor', remaining: 1, sold_out: false, can_purchase: true }]
	};

	// A holder lands on the ticket, so the map does not open by itself.
	it.each<[string, Viewer, boolean]>([
		['a ticket holder who may buy more', { ...member(), status: holder }, false],
		['a signed-out visitor', guest, true]
	])('still offers the map to %s', async (_name, viewer, opens) => {
		writeTierMapPref();
		await visit({ viewer, tiers: [tier('Floor', { sector })], guestCheckout: true });
		await tick(); // let `onMount` run
		expect(mapButton()).toBeEnabled();
		expect(mapDialog().hasSeatingMap).toBe(true);
		expect(mapDialog().showVenueOverview).toBe(opens);
	});

	it('does not offer the map when the sector tier quota is used up', async () => {
		const status: EventUserStatusResponse = {
			tickets: [],
			can_purchase_more: true,
			remaining_tickets: [
				{ tier_id: 'Floor', remaining: 0, sold_out: false, can_purchase: true },
				{ tier_id: 'Open', remaining: 3, sold_out: false, can_purchase: true }
			]
		};
		await visit({ viewer: { ...member(), status }, tiers: [seated(), tier('Open')] });
		expectRefused('Floor', m['tierCardAdmin.limitReached']());
		expect(mapButton()).not.toBeInTheDocument();
	});
});

describe('event page purchase rules: note for owners and staff', () => {
	const note = () => screen.queryByText(m['ticketTierList.runsEventNote']());

	it.each<[string, Viewer, TicketTierSchema]>([
		['owner, members tier', { ...user, role: 'owner' }, tier('Entry', membersTier)],
		['staff, invited tier', { ...user, role: 'staff' }, tier('Entry', invitedTier)],
		[
			'owner, public tier restricted to Gold',
			{ ...user, role: 'owner' },
			tier('Entry', { restricted_to_membership_tiers: [GOLD] })
		]
	])('shows for %s', async (_name, viewer, offered) => {
		await visit({ viewer, tiers: [offered] });
		expect(note()).toBeInTheDocument();
	});

	it.each<[string, Viewer, TicketTierSchema]>([
		['a member', member(), tier('Entry', membersTier)],
		['a signed-out visitor', guest, no('Entry', membersTier)],
		['an owner when no ticket is limited', { ...user, role: 'owner' }, tier('Entry')]
	])('is absent for %s', async (_name, viewer, offered) => {
		await visit({ viewer, tiers: [offered] });
		expect(screen.getByText('Entry')).toBeInTheDocument();
		expect(note()).not.toBeInTheDocument();
	});
});

describe('event page schedule place (#1552)', () => {
	beforeEach(() => eventSchedule.mockClear());
	afterEach(() => {
		eventExtra = {};
	});

	const vienna = { name: 'Vienna', country: 'Austria' };

	it.each<[string, Record<string, unknown>, string]>([
		["the venue's city before the event's", { venue: { city: { name: 'Graz' } } }, 'Graz'],
		["the event's city when the venue has none", { venue: { city: null } }, 'Vienna']
	])('passes %s', async (_name, extra, place) => {
		eventExtra = { city: vienna, ...extra };
		await visit({ viewer: guest, tiers: [] });

		const props = eventSchedule.mock.calls[0][1] as { place?: string };
		expect(props.place).toBe(place);
	});
});

describe('event page purchase rules: viewer stock (#1597)', () => {
	const sector = { id: 'sector-1', name: 'Floor', kind: 'standing' as const };
	const waived = tier('Entry', { total_available: 0, capacity_waived: true, sector });

	it.each<[string, Viewer, boolean]>([
		['a signed-in viewer', user, false],
		['a guest with a link', linkHolder, true]
	])('sells one ticket of a sold-out tier to %s', async (_name, viewer, guestCheckout) => {
		await visit({ viewer, tiers: [waived], guestCheckout });
		expect(mapButton()).toBeEnabled();
		await expectCanBuy('Entry');
		expect(addButton('Entry')).toBeDisabled();
		expect(screen.queryByText(m['tierCard.soldOut']())).not.toBeInTheDocument();
	});

	// A ticket holder with a waitlist offer: my-status says 1, and the flag decides.
	const status: EventUserStatusResponse = {
		tickets: [],
		can_purchase_more: true,
		remaining_tickets: [{ tier_id: 'Entry', remaining: 1, sold_out: false, can_purchase: true }]
	};

	it('sells the ticket of a waitlist offer', async () => {
		await visit({ viewer: { ...user, status }, tiers: [waived] });
		await expectCanBuy('Entry');
	});

	it('keeps the tier sold out without the flag, also when my-status says 1', async () => {
		await visit({ viewer: { ...user, status }, tiers: [{ ...waived, capacity_waived: false }] });
		expect(screen.getByRole('button', { name: m['tierCardAdmin.soldOut']() })).toBeDisabled();
		expect(addButton('Entry')).not.toBeInTheDocument();
		expect(mapButton()).not.toBeInTheDocument();
	});

	it('refuses a second tier in the cart', async () => {
		await visit({ viewer: user, tiers: [waived, tier('Other')] });
		await expectCanBuy('Entry');
		expect(screen.getByText(m['cart.oneTicketOnly']())).toBeInTheDocument();
		expect(addButton('Other')).not.toBeInTheDocument();
	});
});

describe('event page: questionnaire link for guests', () => {
	// With its invitation: the cookie can hold the one of another event by now.
	it.each([
		['no invitation', guest, ''],
		['an invitation', linkHolder, '?et=link-1']
	])('gives the sidebar and the dialogs the link, with %s', async (_name, viewer, query) => {
		eventExtra = { accept_guest_questionnaires: true };
		api.eventpublicguestquestionnaireListGuestQuestionnaires.mockResolvedValue({
			data: { open: true, questionnaires: [{ id: 'q1' }] }
		});
		await visit({ viewer, guestCheckout: true, tiers: [tier('Entry')] });

		const href = `/events/org/gig/questionnaire/q1${query}`;
		expect(actionSidebar.mock.calls.at(-1)?.[1].guestQuestionnaireHref).toBe(href);
		expect(purchaseDialogs.mock.calls.at(-1)?.[1].questionnaireHref).toBe(href);
		eventExtra = {};
	});
});
