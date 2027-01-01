/**
 * The status request failed (#1622): the real `load` and the real page. The page says so,
 * offers a retry, and offers no purchase or RSVP by any other way until the retry succeeds.
 */
import { render, screen, waitFor } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { QueryClient } from '@tanstack/svelte-query';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import QueryClientTestWrapper from '$lib/test-utils/QueryClientTestWrapper.svelte';
import * as m from '$lib/paraglide/messages.js';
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
	userpreferencesGetGeneralPreferences: vi.fn()
}));
vi.mock('$lib/api', async (importOriginal) => ({
	...(await importOriginal<typeof import('$lib/api')>()),
	...api
}));
const reloadPage = vi.hoisted(() => vi.fn());
vi.mock('$lib/utils/reload-page', () => ({ reloadPage }));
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
const stub = vi.hoisted(() => () => ({ default: () => undefined }));
vi.mock('$lib/components/events/EventHeader.svelte', stub);
vi.mock('$lib/components/events/EventDetails.svelte', stub);
vi.mock('$lib/components/events/EventQuickInfo.svelte', stub);
vi.mock('$lib/components/events/BookmarkButton.svelte', stub);
vi.mock('./EventSideCards.svelte', stub);
const pageNav = vi.hoisted(() => vi.fn());
vi.mock('$lib/components/events/EventPageNav.svelte', () => ({ default: pageNav }));
const passOffers = vi.hoisted(() => vi.fn());
vi.mock('$lib/components/series-passes/EventSeriesPassOffers.svelte', () => ({
	default: passOffers
}));
const purchaseDialogs = vi.hoisted(() => vi.fn());
vi.mock('$lib/components/events/EventPurchaseDialogs.svelte', () => ({
	default: purchaseDialogs
}));
vi.mock('$lib/components/announcements/EventAnnouncements.svelte', stub);

const TIER = {
	id: 'tier-1',
	event_id: 'event-1',
	name: 'Entry',
	price: '0',
	currency: 'EUR',
	payment_method: 'free',
	price_type: 'fixed',
	visibility: 'public',
	purchasable_by: 'public',
	total_available: null,
	groups_available: null,
	seat_assignment_mode: 'none',
	sector: { id: 'sector-1', name: 'Floor' },
	can_purchase: true
};

const answer = (status: number) => ({
	error: { detail: 'x' },
	response: new Response(null, { status })
});
const noAnswer = { error: {}, response: undefined };
const eligible = (next_step: 'rsvp' | 'purchase_ticket') => ({
	data: { allowed: true, event_id: 'event-1', next_step },
	response: new Response(null, { status: 200 })
});

async function visit(
	statusResult: unknown,
	requiresTicket: boolean,
	token?: string
): Promise<void> {
	api.eventpublicdiscoveryGetEventTokenDetails.mockResolvedValue({
		data: { id: token, event: 'event-1', grants_invitation: true, ticket_tiers: [] }
	});
	api.eventpublicattendanceGetMyEventStatus.mockResolvedValue(statusResult);
	api.eventpublicdetailsGetEventBySlugs.mockResolvedValue({
		data: {
			id: 'event-1',
			slug: 'gig',
			name: 'Gig',
			status: 'open',
			start: '2099-01-01T18:00:00Z',
			end: '2099-01-01T22:00:00Z',
			organization: { id: 'org-1', slug: 'org', name: 'Org' },
			event_series: { id: 'series-1', slug: 'series', name: 'Series' },
			requires_ticket: requiresTicket,
			can_attend_without_login: true,
			potluck_open: false,
			timezone: 'UTC',
			faq: [],
			tags: []
		},
		response: new Response(null, { status: 200 })
	});
	api.eventpublicticketsListTiers.mockResolvedValue({ data: [TIER] });
	api.permissionMyPermissions.mockResolvedValue({
		data: { memberships: {}, organization_permissions: {} }
	});
	api.potluckListPotluckItems.mockResolvedValue({ data: [] });
	api.eventpublicdetailsListResources.mockResolvedValue({ data: { results: [] } });
	api.userpreferencesGetGeneralPreferences.mockResolvedValue({ data: {} });
	const url = new URL(`https://revel.test/events/org/gig${token ? `?et=${token}` : ''}`);
	const data = await load({
		params: { org_slug: 'org', event_slug: 'gig' },
		locals: { user: { accessToken: 'jwt' }, tenant: null },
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

// The sidebar renders twice: at the top on mobile, in the right column on desktop.
const failedTexts = () => screen.queryAllByText(m['eventActionSidebar.statusLoadFailed']());
const retryButtons = () => screen.queryAllByRole('button', { name: m['seriesPass.retry']() });
// Without a status the button says "Get Tickets", with one it names the next step.
const getTickets = () => [
	...screen.queryAllByRole('button', { name: m['actionButton.getTickets']() }),
	...screen.queryAllByRole('button', { name: m['eligibility.actionButton.purchase_ticket']() })
];
const rsvpYes = () => screen.queryAllByRole('button', { name: /^RSVP Yes/ });
const addTicket = () =>
	screen.queryAllByRole('button', { name: m['cart.addOne']({ tierName: 'Entry' }) });
const seatMapOffered = () =>
	(purchaseDialogs.mock.calls.at(-1)?.[1] as { hasSeatingMap: boolean }).hasSeatingMap;
const navHasTiers = () => (pageNav.mock.calls.at(-1)?.[1] as { hasTiers: boolean }).hasTiers;

function expectNothingOffered(): void {
	expect(getTickets()).toHaveLength(0);
	expect(rsvpYes()).toHaveLength(0);
	expect(addTicket()).toHaveLength(0);
	expect(screen.queryByText('Entry')).toBeNull();
	expect(seatMapOffered()).toBe(false);
	expect(navHasTiers()).toBe(false);
	expect(passOffers).not.toHaveBeenCalled();
}

beforeEach(() => {
	vi.clearAllMocks();
	sessionStorage.clear();
	vi.stubGlobal(
		'fetch',
		vi.fn(() => Promise.reject(new Error('network')))
	);
});

const FAILURES = [
	['no response', noAnswer],
	['500', answer(500)],
	['429', answer(429)]
] as const;

describe('event page: the status request failed', () => {
	it.each(FAILURES)('ticketed event, %s: a retry, and no way to buy', async (_name, failure) => {
		await visit(failure, true);
		expect(failedTexts()).toHaveLength(2);
		expect(retryButtons()).toHaveLength(2);
		expectNothingOffered();
	});

	it.each(FAILURES)('RSVP event, %s: a retry, and no RSVP buttons', async (_name, failure) => {
		await visit(failure, false);
		expect(failedTexts()).toHaveLength(2);
		expectNothingOffered();
	});

	it('offers the tickets after a retry that succeeds', async () => {
		await visit(noAnswer, true);
		api.eventpublicattendanceGetMyEventStatus.mockResolvedValue(eligible('purchase_ticket'));
		await userEvent.click(retryButtons()[0]);

		await waitFor(() => expect(failedTexts()).toHaveLength(0));
		expect(getTickets()).toHaveLength(2);
		expect(addTicket()).toHaveLength(1);
		expect(seatMapOffered()).toBe(true);
		expect(navHasTiers()).toBe(true);
		expect(passOffers).toHaveBeenCalled();
	});

	it('offers the RSVP after a retry that succeeds', async () => {
		await visit(noAnswer, false);
		api.eventpublicattendanceGetMyEventStatus.mockResolvedValue(eligible('rsvp'));
		await userEvent.click(retryButtons()[0]);
		await waitFor(() => expect(rsvpYes()).toHaveLength(2));
		expect(failedTexts()).toHaveLength(0);
	});

	// 401: in the browser it says only that the page has no usable token yet.
	it.each([...FAILURES, ['401', answer(401)] as const])(
		'keeps the message after a retry that fails: %s',
		async (_name, failure) => {
			await visit(noAnswer, true);
			api.eventpublicattendanceGetMyEventStatus.mockClear();
			api.eventpublicattendanceGetMyEventStatus.mockResolvedValue(failure);
			await userEvent.click(retryButtons()[0]);
			await waitFor(() =>
				expect(api.eventpublicattendanceGetMyEventStatus).toHaveBeenCalledTimes(1)
			);
			await waitFor(() => expect(failedTexts()).toHaveLength(2));
			expectNothingOffered();
			expect(reloadPage).not.toHaveBeenCalled();
		}
	);

	// Only the server can tell why: it has the invitation cookie, and it knows if the event is gone.
	it('a retry that gets a 404 loads the page again, and offers nothing', async () => {
		await visit(noAnswer, true);
		expect(reloadPage).not.toHaveBeenCalled();
		api.eventpublicattendanceGetMyEventStatus.mockResolvedValue(answer(404));
		await userEvent.click(retryButtons()[0]);

		await waitFor(() => expect(reloadPage).toHaveBeenCalledTimes(1));
		expectNothingOffered();
	});

	it('a retry that is refused (403) ends the temporary error', async () => {
		await visit(noAnswer, true);
		api.eventpublicattendanceGetMyEventStatus.mockResolvedValue(answer(403));
		await userEvent.click(retryButtons()[0]);

		// The page is then the same as after a refusal in `load`.
		await waitFor(() => expect(failedTexts()).toHaveLength(0));
		expect(retryButtons()).toHaveLength(0);
		expect(addTicket()).toHaveLength(1);
		await waitFor(() => expect(document.activeElement).not.toBe(document.body));
	});

	it('the retry sends the invitation link, as the page load does', async () => {
		await visit(noAnswer, true, 'invite-1');
		const status = api.eventpublicattendanceGetMyEventStatus;
		status.mockClear();
		status.mockResolvedValue(eligible('purchase_ticket'));
		await userEvent.click(retryButtons()[0]);

		await waitFor(() => expect(failedTexts()).toHaveLength(0));
		expect(status.mock.calls[0][0].headers).toEqual({ 'X-Event-Token': 'invite-1' });
	});

	it('a refusal (403) is not a temporary error', async () => {
		await visit(answer(403), true);
		expect(failedTexts()).toHaveLength(0);
		expect(retryButtons()).toHaveLength(0);
		// A missing status is not a refusal by the event (#1574).
		expect(seatMapOffered()).toBe(true);
	});

	it('shows no error when the status loads', async () => {
		await visit(eligible('purchase_ticket'), true);
		expect(failedTexts()).toHaveLength(0);
		expect(getTickets()).toHaveLength(2);
	});
});
