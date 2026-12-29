/**
 * Organizer checkboxes (#1610): arrange helpers, page objects and an axe check
 * for journeys/j34-checkboxes. The names and texts are those of messages/en.json.
 */
import AxeBuilder from '@axe-core/playwright';
import { expect, type Locator, type Page } from '@playwright/test';
import { ApiClient } from './api';
import {
	createTicketedEvent,
	createTicketTier,
	deleteDefaultTier,
	type CreatedEvent
} from './factories';
import type { ThrowawayUser } from './factories';
import { PERSONAS } from './personas';

export const EVENT_LEGEND = 'For this event';
export const PASS_LEGEND = 'For this pass';
export const tierLegend = (tierName: string): string => `For “${tierName}”`;
export const MISSING_TICK = 'Tick this box to continue.';
export const LINKS_NEW_TAB = 'Links open in a new tab.';
export const LONG_TEXT_LABEL = 'I agree to the text above';
export const CHANGED_NOTICE =
	'The organizer changed the checkboxes. Please read them and tick them again.';

export interface BoxInput {
	text: string;
	required: boolean;
}

/** A box as the API gives it back. */
export interface Box extends BoxInput {
	id: string;
}

export interface Answer {
	id: string;
	accepted: boolean;
}

export interface CheckoutBody {
	items: Array<{ tier_id: string; checkboxes?: Answer[] }>;
	checkboxes?: Answer[];
}

// --- Arrange ---------------------------------------------------------------

/** The seeded owner, or the owner of a throwaway organization. */
function ownerApi(
	owner: ThrowawayUser | typeof PERSONAS.owner = PERSONAS.owner
): Promise<ApiClient> {
	return ApiClient.login(owner.email, owner.password);
}

/**
 * Fail (never skip) when the API does not give the boxes back with ids: a
 * backend without be#2071 ignores the field.
 */
export function assertStored(boxes: Box[] | undefined, sent: BoxInput[], where: string): Box[] {
	const message = `${where}: the API must return ${sent.length} checkboxes with ids (backend be#2071)`;
	expect(boxes?.length ?? 0, message).toBe(sent.length);
	const stored = boxes ?? [];
	for (const [index, box] of stored.entries()) {
		expect(box.id, message).toEqual(expect.any(String));
		expect(box.required, message).toBe(sent[index].required);
	}
	return stored;
}

export async function updateTierCheckboxes(
	eventId: string,
	tierId: string,
	boxes: BoxInput[],
	owner?: ThrowawayUser
): Promise<Box[]> {
	const api = await ownerApi(owner);
	const tier = await api.put<{ checkboxes?: Box[] }>(
		`/api/event-admin/${eventId}/ticket-tier/${tierId}`,
		{ checkboxes: boxes }
	);
	return assertStored(tier.checkboxes, boxes, 'Tier update');
}

export async function updateEventCheckboxes(
	eventId: string,
	boxes: BoxInput[],
	owner?: ThrowawayUser
): Promise<Box[]> {
	const api = await ownerApi(owner);
	// A partial PUT: the backend writes only the sent fields. No If-Match, so no 412.
	const event = await api.put<{ checkboxes?: Box[] }>(`/api/event-admin/${eventId}`, {
		checkboxes: boxes
	});
	return assertStored(event.checkboxes, boxes, 'Event update');
}

export interface ArrangedCheckboxEvent {
	event: CreatedEvent;
	tier: { id: string; name: string };
	eventBoxes: Box[];
	tierBoxes: Box[];
}

/**
 * An event with one tier (the only one), with the given boxes. The boxes are
 * read back through the public routes that the buyer's page uses.
 */
export async function createCheckboxEvent(options: {
	eventBoxes?: BoxInput[];
	tierBoxes?: BoxInput[];
	event?: Record<string, unknown>;
	tier?: Record<string, unknown>;
}): Promise<ArrangedCheckboxEvent> {
	const { eventBoxes = [], tierBoxes = [] } = options;
	const event = await createTicketedEvent({
		freeTier: false,
		event: {
			require_ticket_names: false,
			...(eventBoxes.length > 0 ? { checkboxes: eventBoxes } : {}),
			...options.event
		}
	});
	await deleteDefaultTier(event.id);
	const tier = await createTicketTier(event.id, {
		name: 'Box Entry',
		payment_method: 'offline',
		price: '10.00',
		seat_assignment_mode: 'none',
		total_quantity: 50,
		...(tierBoxes.length > 0 ? { checkboxes: tierBoxes } : {}),
		...options.tier
	});

	const api = await ownerApi();
	const detail = await api.get<{ checkboxes?: Box[] }>(`/api/events/${event.id}`);
	const tiers = await api.get<Array<{ id: string; checkboxes?: Box[] }>>(
		`/api/events/${event.id}/tickets/tiers`
	);
	return {
		event,
		tier,
		eventBoxes: eventBoxes.length ? assertStored(detail.checkboxes, eventBoxes, 'Event') : [],
		tierBoxes: tierBoxes.length
			? assertStored(tiers.find((t) => t.id === tier.id)?.checkboxes, tierBoxes, 'Tier list')
			: []
	};
}

/** An event without tickets, with event boxes: the boxes come with an RSVP "yes". */
export async function createRsvpCheckboxEvent(
	eventBoxes: BoxInput[],
	overrides: Record<string, unknown> = {}
): Promise<{ event: CreatedEvent; boxes: Box[] }> {
	const event = await createTicketedEvent({
		freeTier: false,
		event: { requires_ticket: false, checkboxes: eventBoxes, ...overrides }
	});
	const api = await ownerApi();
	const detail = await api.get<{ checkboxes?: Box[] }>(`/api/events/${event.id}`);
	return { event, boxes: assertStored(detail.checkboxes, eventBoxes, 'RSVP event') };
}

// --- What the server holds -------------------------------------------------

export interface AdminTicket {
	id: string;
	status: string;
}

/** The buyer's tickets of the event that are not cancelled, as the organizer sees them. */
export async function heldTickets(eventId: string, buyerEmail: string): Promise<AdminTicket[]> {
	const api = await ownerApi();
	const page = await api.get<{ results: AdminTicket[] }>(
		`/api/event-admin/${eventId}/tickets?search=${encodeURIComponent(buyerEmail)}`
	);
	return page.results.filter((ticket) => ticket.status !== 'cancelled');
}

/** The number of places of the tier that are taken (pending ones too). */
export async function tierSold(eventId: string, tierId: string): Promise<number | undefined> {
	const api = await ownerApi();
	const page = await api.get<{ results: Array<{ id: string; quantity_sold: number }> }>(
		`/api/event-admin/${eventId}/ticket-tiers`
	);
	return page.results.find((tier) => tier.id === tierId)?.quantity_sold;
}

/** The answers that the organizer's ticket detail gives, with their time. */
export async function expectStoredAnswers(
	eventId: string,
	ticketId: string,
	expected: Array<{ text: string; accepted: boolean }>,
	owner?: ThrowawayUser
): Promise<void> {
	const api = await ownerApi(owner);
	const ticket = await api.get<{
		checkbox_answers?: Array<{ text: string; accepted: boolean }>;
		checkbox_answered_at?: string | null;
	}>(`/api/event-admin/${eventId}/tickets/${ticketId}`);
	const stored = (ticket.checkbox_answers ?? []).map(({ text, accepted }) => ({ text, accepted }));
	expect(stored).toHaveLength(expected.length);
	expect(stored).toEqual(expect.arrayContaining(expected));
	expect(ticket.checkbox_answered_at, 'the answers have a time').toEqual(expect.any(String));
}

// --- Page objects ----------------------------------------------------------

/** The organizer's list of checkbox rows, in the event editor or the tier form. */
export class CheckboxEditorPage {
	readonly root: Locator;

	/** @param scope the attendance section or the tier dialog. */
	constructor(scope: Locator) {
		const heading = scope.page().getByRole('heading', { name: 'Checkboxes', exact: true });
		// The innermost block with the heading: the group of the editor alone.
		this.root = scope.locator('div').filter({ has: heading }).last();
	}

	get addButton(): Locator {
		return this.root.getByRole('button', { name: 'Add checkbox' });
	}

	get limit(): Locator {
		return this.root.getByText('You can add up to 3 checkboxes.');
	}

	get rows(): Locator {
		return this.root.getByRole('group', { name: /^Text of checkbox \d$/ });
	}

	row(number: number): Locator {
		return this.root.getByRole('group', { name: `Text of checkbox ${number}`, exact: true });
	}

	text(number: number): Locator {
		return this.row(number).getByRole('textbox', {
			name: `Text of checkbox ${number}`,
			exact: true
		});
	}

	required(number: number): Locator {
		return this.row(number).getByRole('checkbox', { name: 'Required', exact: true });
	}

	blankError(number: number): Locator {
		return this.row(number).getByText('Enter a text or remove this checkbox.');
	}

	async fill(number: number, value: string): Promise<void> {
		const box = this.text(number);
		// A plain textarea stands in until the rich editor loads; wait for the editor.
		await expect(box).toHaveAttribute('contenteditable', 'true');
		await box.fill(value);
		await expect(box).toHaveText(value);
	}

	async add(value?: string): Promise<void> {
		const count = await this.rows.count();
		await this.addButton.click();
		await expect(this.rows).toHaveCount(count + 1);
		if (value !== undefined) await this.fill(count + 1, value);
	}

	async move(number: number, direction: 'up' | 'down'): Promise<void> {
		await this.root.getByRole('button', { name: `Move checkbox ${number} ${direction}` }).click();
	}

	async remove(number: number): Promise<void> {
		await this.root.getByRole('button', { name: `Remove checkbox ${number}` }).click();
	}

	/** Texts and required switches, in order. */
	async expectRows(expected: BoxInput[]): Promise<void> {
		await expect(this.rows).toHaveCount(expected.length);
		for (const [index, row] of expected.entries()) {
			await expect(this.text(index + 1)).toHaveText(row.text);
			await expect(this.required(index + 1)).toBeChecked({ checked: row.required });
		}
	}
}

/** One group of buyer boxes, found by its legend. */
export class CheckboxGroup {
	readonly locator: Locator;

	constructor(root: Locator, legend: string) {
		this.locator = root.getByRole('group', { name: legend, exact: true });
	}

	box(name: string): Locator {
		return this.locator.getByRole('checkbox', { name, exact: true });
	}

	link(name: string): Locator {
		return this.locator.getByRole('link', { name, exact: true });
	}

	get newTabNotice(): Locator {
		return this.locator.getByText(LINKS_NEW_TAB);
	}

	async tick(name: string): Promise<void> {
		await this.box(name).check();
		await expect(this.box(name)).toBeChecked();
	}

	async expectUnticked(count: number): Promise<void> {
		const boxes = this.locator.getByRole('checkbox');
		await expect(boxes).toHaveCount(count);
		for (let index = 0; index < count; index++) {
			await expect(boxes.nth(index)).not.toBeChecked();
		}
	}

	async expectMissing(name: string): Promise<void> {
		await expect(this.box(name)).toHaveAttribute('aria-invalid', 'true');
		await expect(this.box(name)).toHaveAccessibleDescription(new RegExp(MISSING_TICK));
	}

	async expectNoError(name: string): Promise<void> {
		await expect(this.box(name)).not.toHaveAttribute('aria-invalid', 'true');
	}
}

type ConfirmLabel = 'Reserve' | 'Claim' | 'Pay Now';

/** The checkout sheet that opens from the cart. */
export class CheckoutSheetPage {
	readonly dialog: Locator;
	/** The inner scroll container of the dialog. */
	readonly body: Locator;

	constructor(private readonly page: Page) {
		this.dialog = page.getByRole('dialog', { name: 'Checkout' });
		this.body = this.dialog.locator('div.overflow-y-auto').first();
	}

	/** Put `quantity` tickets of the tier in the cart and press Buy or Claim. */
	async openFromCart(tierName: string, quantity = 1): Promise<void> {
		await addToCartAndBuy(this.page, tierName, quantity);
		await expect(this.dialog).toBeVisible();
	}

	button(label: ConfirmLabel): Locator {
		return this.dialog.getByRole('button', { name: label, exact: true });
	}

	async confirm(label: ConfirmLabel): Promise<void> {
		await this.button(label).click();
	}

	notice(text: string): Locator {
		return this.dialog.getByRole('alert').filter({ hasText: text });
	}
}

export async function addToCartAndBuy(page: Page, tierName: string, quantity = 1): Promise<void> {
	const stepper = page.getByRole('group', { name: `Quantity for ${tierName}` });
	for (let count = 1; count <= quantity; count++) {
		await stepper.getByRole('button', { name: `Add one ${tierName}` }).click();
		await expect(stepper.locator('span[aria-live="polite"]')).toHaveText(String(count));
	}
	await page
		.getByTestId('cart-summary-bar')
		.getByRole('button', { name: /^(Buy|Claim)$/ })
		.click();
}

/**
 * Calls `onBody` for each POST of the page to a matching path. It uses a route
 * that changes nothing: our API client clones its requests, and Playwright can
 * read the body of a cloned request only when a route is active (else `null`).
 */
async function trackPosts(
	page: Page,
	path: RegExp,
	onBody: (match: RegExpMatchArray, body: unknown) => void
): Promise<void> {
	await page.route(
		(url) => path.test(url.pathname),
		async (route) => {
			const request = route.request();
			const match = new URL(request.url()).pathname.match(path);
			if (match && request.method() === 'POST') onBody(match, request.postDataJSON());
			await route.fallback();
		}
	);
}

/** The bodies of the checkout requests that the page sends from now on. */
export async function trackCheckoutRequests(page: Page): Promise<CheckoutBody[]> {
	const bodies: CheckoutBody[] = [];
	await trackPosts(page, /\/api\/events\/[^/]+\/checkout(\/public)?$/, (_match, body) => {
		bodies.push(body as CheckoutBody);
	});
	return bodies;
}

/** The bodies of the series pass checkouts that the page sends from now on. */
export async function trackPassCheckouts(page: Page): Promise<Array<{ checkboxes?: Answer[] }>> {
	const bodies: Array<{ checkboxes?: Answer[] }> = [];
	await trackPosts(page, /\/api\/series-passes\/[^/]+\/checkout$/, (_match, body) => {
		bodies.push(body as { checkboxes?: Answer[] });
	});
	return bodies;
}

export interface RsvpRequest {
	answer: string;
	body: { note?: string; email?: string; checkboxes?: Answer[] } | null;
}

/** The RSVP requests that the page sends from now on. */
export async function trackRsvpRequests(page: Page): Promise<RsvpRequest[]> {
	const requests: RsvpRequest[] = [];
	await trackPosts(page, /\/api\/events\/[^/]+\/rsvp\/(yes|no|maybe)(\/public)?$/, (match, body) =>
		requests.push({ answer: match[1], body: body as RsvpRequest['body'] })
	);
	return requests;
}

// --- Accessibility ---------------------------------------------------------

/** No serious or critical axe violation (WCAG 2.1 A and AA) inside `locator`. */
export async function expectNoAxeViolations(locator: Locator, name: string): Promise<void> {
	const marker = `axe-${Date.now()}`;
	// A dialog that still fades in gives false contrast failures.
	await locator.evaluate(async (element, value) => {
		element.setAttribute('data-e2e-axe', value);
		await Promise.all(
			element
				.getAnimations({ subtree: true })
				.filter((animation) => animation.effect?.getTiming().iterations !== Infinity)
				.map((animation) => animation.finished.catch(() => undefined))
		);
	}, marker);
	const results = await new AxeBuilder({ page: locator.page() })
		.include(`[data-e2e-axe="${marker}"]`)
		.withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
		.analyze();
	await locator.evaluate((element) => element.removeAttribute('data-e2e-axe'));

	const severe = results.violations.filter(
		(v) => v.impact === 'serious' || v.impact === 'critical'
	);
	const report = severe
		.map((v) => `[${v.impact}] ${v.id}: ${v.help} (${v.nodes.map((n) => n.target).join(', ')})`)
		.join('\n');
	expect(severe, `Serious/critical axe violations in ${name}:\n${report}`).toHaveLength(0);
}
