/**
 * The page's own wiring of the checkboxes (#1610): what it does when the boxes
 * are loaded again, and when a pending reservation is cancelled. The real `load`
 * and the real page run against a mocked API.
 */
import { render, screen, waitFor, within } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { QueryClient } from '@tanstack/svelte-query';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import QueryClientTestWrapper from '$lib/test-utils/QueryClientTestWrapper.svelte';
import * as m from '$lib/paraglide/messages.js';
import { authStore } from '$lib/stores/auth.svelte';
import { load } from './+page.server';
import Page from './+page.svelte';

const sdk = vi.hoisted(() => ({
	eventpublicdetailsGetEventBySlugs: vi.fn(),
	eventpublicdetailsGetEvent: vi.fn(),
	eventpublicattendanceGetMyEventStatus: vi.fn(),
	potluckListPotluckItems: vi.fn(),
	permissionMyPermissions: vi.fn(),
	eventpublicdetailsListResources: vi.fn(),
	eventpublicticketsListTiers: vi.fn(),
	userpreferencesGetGeneralPreferences: vi.fn(),
	eventpublicticketsMultiTierCheckout: vi.fn(),
	eventpublicticketsCheckoutSession: vi.fn(),
	eventpublicdiscoveryCancelCheckout: vi.fn()
}));
vi.mock('$lib/api/generated/sdk.gen', async (importOriginal) => ({
	...(await importOriginal<typeof import('$lib/api/generated/sdk.gen')>()),
	...sdk
}));
vi.mock('svelte-sonner', () => ({ toast: { error: vi.fn(), success: vi.fn(), info: vi.fn() } }));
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
// "Your Ticket" is in the dialogs: the test calls its "Cancel" through the props.
const dialogs = vi.hoisted(() => vi.fn());
vi.mock('$lib/components/events/EventPurchaseDialogs.svelte', () => ({ default: dialogs }));

const box = (id: string) => ({ id, text: `Rule ${id}`, required: true });
const tier = {
	id: 'tier-1',
	event_id: 'event-1',
	name: 'Entry',
	price: '10.00',
	currency: 'EUR',
	payment_method: 'online',
	price_type: 'fixed',
	visibility: 'public',
	purchasable_by: 'public',
	total_available: null,
	seat_assignment_mode: 'none',
	can_purchase: true,
	checkboxes: [box('t1')]
};

beforeEach(() => {
	authStore.resetForSwap();
	vi.clearAllMocks();
	sdk.eventpublicdetailsGetEventBySlugs.mockResolvedValue({
		data: {
			id: 'event-1',
			slug: 'gig',
			name: 'Gig',
			organization: { id: 'org-1', slug: 'org', name: 'Org' },
			requires_ticket: true,
			potluck_open: false,
			timezone: 'UTC',
			faq: [],
			checkboxes: [box('e1')]
		},
		response: new Response(null, { status: 200 })
	});
	sdk.eventpublicticketsListTiers.mockResolvedValue({ data: [tier] });
	sdk.eventpublicattendanceGetMyEventStatus.mockResolvedValue({
		data: { allowed: true, event_id: 'event-1' }
	});
	sdk.permissionMyPermissions.mockResolvedValue({
		data: { memberships: {}, organization_permissions: {} }
	});
	sdk.potluckListPotluckItems.mockResolvedValue({ data: [] });
	sdk.eventpublicdetailsListResources.mockResolvedValue({ data: { results: [] } });
	sdk.userpreferencesGetGeneralPreferences.mockResolvedValue({ data: {} });
});

const eventBox = (id = 'e1') => screen.getByRole('checkbox', { name: `Rule ${id}` });

/** The page of a signed-in buyer. */
async function open() {
	const url = new URL('https://revel.test/events/org/gig');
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

/** One ticket, the sheet open, all boxes ticked, "Pay". */
async function pay() {
	const user = userEvent.setup();
	await open();
	await user.click(screen.getByRole('button', { name: m['cart.addOne']({ tierName: 'Entry' }) }));
	const bar = screen.getByTestId('cart-summary-bar');
	await user.click(within(bar).getByRole('button', { name: /^(Buy|Claim)$/ }));
	await screen.findByRole('dialog');
	await user.click(eventBox('t1'));
	await user.click(eventBox());
	await user.click(screen.getByRole('button', { name: m['cartSheet.payNow']() }));
}

/** The browser shows this page again from its back/forward cache. */
function comeBack(): void {
	const event = new Event('pageshow');
	Object.defineProperty(event, 'persisted', { value: true });
	window.dispatchEvent(event);
}

describe('event page checkboxes', () => {
	it('shows the new event box after a "checkbox_changed" refusal', async () => {
		sdk.eventpublicticketsMultiTierCheckout.mockResolvedValue({
			error: { detail: 'Changed.', code: 'checkbox_changed', checkbox_ids: ['e1'] },
			response: { status: 409 }
		});
		sdk.eventpublicdetailsGetEvent.mockResolvedValue({ data: { checkboxes: [box('e2')] } });

		await pay();

		expect(await screen.findByRole('checkbox', { name: 'Rule e2' })).not.toBeChecked();
		expect(screen.queryByRole('checkbox', { name: 'Rule e1' })).not.toBeInTheDocument();
	});

	it('unlocks the boxes when the pending reservation is cancelled', async () => {
		sdk.eventpublicticketsMultiTierCheckout.mockResolvedValue({
			data: { requires_payment: true, reservation_id: 'res-1' }
		});
		sdk.eventpublicticketsCheckoutSession.mockResolvedValue({
			error: { detail: 'later' },
			response: { status: 500 }
		});
		sdk.eventpublicdiscoveryCancelCheckout.mockResolvedValue({ data: {} });
		await pay();
		await waitFor(() => expect(eventBox()).toHaveAttribute('aria-disabled', 'true'));

		const props = dialogs.mock.calls[0][1] as { onCancelReservation: (id: string) => void };
		props.onCancelReservation('payment-1');

		await waitFor(() => expect(eventBox()).not.toHaveAttribute('aria-disabled'));
		expect(eventBox()).not.toBeChecked();
		expect(eventBox('t1')).not.toBeChecked();
	});

	it('shows the pending ticket after a return from the payment page, and keeps the cart', async () => {
		const user = userEvent.setup();
		await open();
		await user.click(screen.getByRole('button', { name: m['cart.addOne']({ tierName: 'Entry' }) }));
		const pending = {
			id: 'ticket-1',
			status: 'pending',
			tier: { id: 'tier-1', payment_method: 'online' },
			payment: { id: 'payment-1', status: 'pending' }
		};
		sdk.eventpublicattendanceGetMyEventStatus.mockClear();
		sdk.eventpublicattendanceGetMyEventStatus.mockResolvedValue({
			data: { event_id: 'event-1', tickets: [pending], can_purchase_more: true }
		});
		authStore.setAccessToken('jwt');

		comeBack();

		await waitFor(() => expect(sdk.eventpublicattendanceGetMyEventStatus).toHaveBeenCalledTimes(1));
		// "Resume Payment" and the cancel read these tickets.
		const props = dialogs.mock.calls[0][1] as { userTickets: unknown[] };
		await waitFor(() => expect(props.userTickets).toEqual([pending]));
		expect(screen.getByTestId('cart-summary-bar')).toBeInTheDocument();
	});

	it('unlocks the boxes after a step back when no payment is pending any more', async () => {
		sdk.eventpublicticketsMultiTierCheckout.mockResolvedValue({
			data: { requires_payment: true, reservation_id: 'res-1' }
		});
		sdk.eventpublicticketsCheckoutSession.mockResolvedValue({
			error: { detail: 'later' },
			response: { status: 500 }
		});
		await pay();
		await waitFor(() => expect(eventBox()).toHaveAttribute('aria-disabled', 'true'));
		authStore.setAccessToken('jwt');

		comeBack();

		await waitFor(() => expect(eventBox()).not.toHaveAttribute('aria-disabled'));
		expect(eventBox()).not.toBeChecked();
	});
});

describe('event page notes', () => {
	/** The sheet of a signed-in buyer. The boxes open it, with or without notes. */
	async function openSheet(acceptsNotes: boolean) {
		const loaded = await sdk.eventpublicdetailsGetEventBySlugs();
		sdk.eventpublicdetailsGetEventBySlugs.mockResolvedValue({
			...loaded,
			data: { ...loaded.data, accept_rsvp_notes: acceptsNotes }
		});
		const user = userEvent.setup();
		await open();
		await user.click(screen.getByRole('button', { name: m['cart.addOne']({ tierName: 'Entry' }) }));
		const bar = screen.getByTestId('cart-summary-bar');
		await user.click(within(bar).getByRole('button', { name: /^(Buy|Claim)$/ }));
		await screen.findByRole('dialog');
	}

	const noteField = () => screen.queryByRole('textbox', { name: m['rsvpNoteDialog.noteLabel']() });

	it('has the note field in the checkout sheet when the event accepts notes', async () => {
		await openSheet(true);

		expect(noteField()).toBeInTheDocument();
	});

	it('has no note field when the event does not accept notes', async () => {
		await openSheet(false);

		expect(eventBox()).toBeInTheDocument();
		expect(noteField()).not.toBeInTheDocument();
	});
});

// On a phone this column is in a grid track that grows with its content: without
// `min-w-0`, one long name in the attendee list makes the page wider than the screen.
it('keeps the main column as wide as the screen', async () => {
	await open();

	const buy = screen.getByRole('button', { name: m['cart.addOne']({ tierName: 'Entry' }) });
	const column = buy.closest('.lg\\:col-span-2');
	expect(column).toHaveClass('min-w-0');
	expect(column?.parentElement).toHaveClass('grid');
});
