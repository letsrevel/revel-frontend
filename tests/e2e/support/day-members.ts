/**
 * Day memberships bought for other people (#1611): arrange helpers and page
 * objects for journeys/j35-day-members. Texts are those of messages/en.json.
 * The specs hold no locator.
 */
import { execFile } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { promisify } from 'node:util';
import { expect, type Browser, type Locator, type Page, type TestInfo } from '@playwright/test';
import { API_URL, ApiClient, ApiError, fetchWithRetry } from './api';
import { CheckboxGroup, CheckoutSheetPage, tierLegend } from './checkboxes';
import {
	createOrganization,
	createTicketedEvent,
	createTicketTier,
	createVerifiedUser,
	deleteDefaultTier,
	isolatedEmail,
	TURNSTILE_TEST_TOKEN,
	uniqueName,
	type CreatedEvent,
	type CreatedOrg,
	type ThrowawayUser
} from './factories';
import { extractLink, waitForEmail, type MailpitMessage } from './mailpit';
import {
	createDayMembershipTier,
	listRegisterEntries,
	openPersonSheet,
	registerPath,
	type RegisterRecord
} from './member-register';
import { gotoHydrated, waitForClientAuth } from './navigation';
import { PERSONAS } from './personas';
import { shot } from './screenshots';
import { authenticateContext } from './session';

export const HOUSE_RULES = 'I accept the day member house rules.';
export const PHOTOS = 'You may take photos of me as a day member.';
export const CHECK_IN_SENTENCE = 'You become a day member only when you check in at the event.';

export interface Person {
	fullName: string;
	email: string;
}

/**
 * A person with a new address. No `+tag`: the backend drops tags when it counts
 * the emails to one address (3 in 24 h) and when it suppresses an address.
 */
export function newPerson(fullName: string): Person {
	return { fullName, email: isolatedEmail(fullName.split(' ')[0]) };
}

// --- Arrange ---------------------------------------------------------------

export interface DayMemberWorld {
	org: CreatedOrg;
	event: CreatedEvent;
	membershipTierId: string;
	tier: { id: string; name: string };
	/** The tier boxes: the required one, then the optional one. */
	boxes: Array<{ id: string }>;
}

export function ownerApi(world: { org: CreatedOrg }): Promise<ApiClient> {
	return ApiClient.login(world.org.owner.email, world.org.owner.password);
}

export interface Notice {
	version: string;
	text: string;
}

export interface AdminTier {
	id: string;
	max_tickets_per_user: number | null;
	day_member_notice?: { version: string; confirmed_at: string } | null;
}

export async function adminTier(world: DayMemberWorld): Promise<AdminTier | undefined> {
	const api = await ownerApi(world);
	const page = await api.get<{ results: AdminTier[] }>(
		`/api/event-admin/${world.event.id}/ticket-tiers`
	);
	return page.results.find((tier) => tier.id === world.tier.id);
}

export async function publicTier(
	viewer: ThrowawayUser,
	world: DayMemberWorld
): Promise<{ id: string; day_members_allowed?: boolean } | undefined> {
	const api = await ApiClient.login(viewer.email, viewer.password);
	const tiers = await api.get<Array<{ id: string; day_members_allowed?: boolean }>>(
		`/api/events/${world.event.id}/tickets/tiers`
	);
	return tiers.find((tier) => tier.id === world.tier.id);
}

/**
 * The seed organization that is connected to Stripe (and has a verified contact
 * email): the only one that can sell an online ticket.
 */
async function stripeOrganization(): Promise<CreatedOrg> {
	const { email, password } = PERSONAS.owner;
	const owner = { email, password, firstName: '', lastName: '' };
	const slug = 'revel-events-collective';
	const api = await ApiClient.login(email, password);
	const org = await api.get<{ id: string; name: string }>(`/api/organizations/${slug}`);
	return { id: org.id, slug, name: org.name, owner, defaultTierId: '' };
}

/**
 * A new organization with a day-membership tier, an event whose check-in is
 * open, and one free ticket tier that grants the membership. With `limit` above
 * 1 the notice is confirmed through the API, and the arrange FAILS when the
 * backend does not know the feature (be#2072).
 */
export async function createDayMemberWorld(
	options: { limit?: number; event?: Record<string, unknown>; online?: boolean } = {}
): Promise<DayMemberWorld> {
	const { limit = 4, online = false } = options;
	const org = online
		? await stripeOrganization()
		: await createOrganization({ publicVisibility: true });
	const membershipTier = await createDayMembershipTier(
		org.owner,
		org.slug,
		uniqueName('Day member')
	);
	const event = await createTicketedEvent({
		owner: org.owner,
		orgSlug: org.slug,
		freeTier: false,
		event: {
			require_ticket_names: false,
			check_in_starts_at: new Date(Date.now() - 60 * 60 * 1000).toISOString(),
			...options.event
		}
	});
	await deleteDefaultTier(event.id, org.owner);

	const notice =
		limit > 1
			? await (
					await ownerApi({ org })
				).get<Notice>(`/api/event-admin/${event.id}/day-member-notice`)
			: null;
	const tier = await createTicketTier(
		event.id,
		{
			name: 'Day ticket',
			payment_method: online ? 'online' : 'free',
			price: online ? '10.00' : '0.00',
			grants_membership_tier_id: membershipTier.id,
			max_tickets_per_user: limit,
			checkboxes: [
				{ text: HOUSE_RULES, required: true },
				{ text: PHOTOS, required: false }
			],
			...(notice ? { day_member_notice_version: notice.version } : {})
		},
		org.owner
	);
	const world = { org, event, membershipTierId: membershipTier.id, tier, boxes: [] };

	const api = await ownerApi(world);
	const stored = await api.get<{
		results: Array<AdminTier & { checkboxes?: Array<{ id: string }> }>;
	}>(`/api/event-admin/${event.id}/ticket-tiers`);
	const created = stored.results.find((row) => row.id === tier.id);
	expect(created?.checkboxes, 'the tier must keep its two checkboxes (be#2071)').toHaveLength(2);
	if (notice) {
		expect(created?.day_member_notice?.version, 'stored notice version (be#2072)').toBe(
			notice.version
		);
		const listed = await publicTier(org.owner, world);
		expect(listed?.day_members_allowed, 'day_members_allowed (be#2072)').toBe(true);
	}
	return { ...world, boxes: created?.checkboxes ?? [] };
}

/** A verified account whose name passes the name filter of the email (no digits). */
export async function createBuyer(): Promise<ThrowawayUser> {
	const user = await createVerifiedUser('DayBuyer', { email: isolatedEmail('buyer') });
	const api = await ApiClient.login(user.email, user.password);
	const profile = {
		first_name: 'Bruno',
		last_name: 'Testbuyer',
		preferred_name: '',
		pronouns: ''
	};
	await api.put('/api/account/me', profile);
	return { ...user, firstName: profile.first_name, lastName: profile.last_name };
}

/** The buyer answers the admission questionnaire of the event, and the owner approves. */
export async function passAdmission(
	buyer: ThrowawayUser,
	world: DayMemberWorld,
	orgQuestionnaireId: string
): Promise<void> {
	const owner = await ownerApi(world);
	const base = `/api/questionnaires/${orgQuestionnaireId}`;
	const { questionnaire } = await owner.get<{ questionnaire: { id: string } }>(base);
	const url = `/api/events/${world.event.id}/questionnaire/${questionnaire.id}`;
	const api = await ApiClient.login(buyer.email, buyer.password);
	const form = await api.get<{ free_text_questions: Array<{ id: string }> }>(url);
	await api.post(`${url}/submit`, {
		questionnaire_id: questionnaire.id,
		status: 'ready',
		free_text_answers: form.free_text_questions.map(({ id }) => ({
			question_id: id,
			answer: 'I like the event.'
		})),
		turnstile_token: TURNSTILE_TEST_TOKEN
	});
	const submissions = await owner.get<{ results: Array<{ id: string }> }>(`${base}/submissions`);
	expect(submissions.results).toHaveLength(1);
	await owner.post(`${base}/submissions/${submissions.results[0].id}/evaluate`, {
		status: 'approved'
	});
}

/** The cart body: the buyer's own ticket (optional) and one ticket for each person. */
function cart(world: DayMemberWorld, persons: Person[], own: boolean) {
	return {
		items: [
			{
				tier_id: world.tier.id,
				tickets: [
					...(own ? [{}] : []),
					...persons.map((person) => ({
						day_member: { full_name: person.fullName, email: person.email }
					}))
				],
				checkboxes: world.boxes.map((box, index) => ({ id: box.id, accepted: index === 0 }))
			}
		]
	};
}

export interface CheckoutAnswer {
	tickets?: Array<{ id: string; status: string }>;
}

export async function buyViaApi(
	buyer: ThrowawayUser,
	world: DayMemberWorld,
	persons: Person[],
	options: { own?: boolean } = {}
): Promise<CheckoutAnswer> {
	const api = await ApiClient.login(buyer.email, buyer.password);
	return api.post<CheckoutAnswer>(
		`/api/events/${world.event.id}/checkout`,
		cart(world, persons, options.own ?? false)
	);
}

/** The newest email to `to` with a link that matches; other emails are passed over. */
export async function waitForEmailWithLink(
	to: string,
	link: RegExp,
	excludeIds: string[] = []
): Promise<MailpitMessage> {
	const seen = [...excludeIds];
	for (;;) {
		const message = await waitForEmail({ to, excludeIds: seen });
		if (link.test(message.HTML) || link.test(message.Text)) return message;
		seen.push(message.ID);
	}
}

/** The path and query of an emailed link: the emailed host is the platform's. */
export function linkPath(message: MailpitMessage, pattern: RegExp): string {
	const url = new URL(extractLink(message, pattern));
	return `${url.pathname}${url.search}`;
}

export const PASS_LINK = /day-member-pass\?token=/;

/** The email that a person gets, and the path of their page. */
export async function personInbox(
	person: Person
): Promise<{ message: MailpitMessage; path: string }> {
	const message = await waitForEmailWithLink(person.email, PASS_LINK);
	return { message, path: linkPath(message, PASS_LINK) };
}

export interface Pass {
	state: string;
	full_name: string | null;
	email: string | null;
	code: string | null;
	pdf_url: string | null;
	apple_wallet_url: string | null;
	google_wallet_url: string | null;
}

/** What the person's page holds, straight from the API. `null` = 404. */
export async function readPass(path: string): Promise<Pass | null> {
	const token = new URL(path, API_URL).searchParams.get('token') ?? '';
	const url = `/api/day-member-pass?token=${encodeURIComponent(token)}`;
	const response = await fetchWithRetry(`${API_URL}${url}`);
	if (response.status === 404) return null;
	if (!response.ok) throw new ApiError(response.status, 'GET', url, await response.text());
	return (await response.json()) as Pass;
}

/** The content of the person's QR code (`guest:<uuid>`). */
export async function passCode(path: string): Promise<string> {
	const pass = await readPass(path);
	expect(pass?.code, 'the waiting page gives the QR code').toMatch(/^guest:[0-9a-f-]{36}$/);
	return pass?.code ?? '';
}

export async function deletePass(path: string): Promise<void> {
	const token = new URL(path, API_URL).searchParams.get('token') ?? '';
	const url = `/api/day-member-pass?token=${encodeURIComponent(token)}`;
	const response = await fetchWithRetry(`${API_URL}${url}`, { method: 'DELETE' });
	if (!response.ok) throw new ApiError(response.status, 'DELETE', url, await response.text());
}

export interface BuyerDayMember {
	state: 'waiting' | 'deleted' | 'checked_in' | 'cancelled';
	full_name: string | null;
	email: string | null;
	email_status: 'queued' | 'sent' | 'not_sent' | null;
}

export interface BuyerTicket {
	id: string;
	status: string;
	event?: { id: string };
	day_member?: BuyerDayMember | null;
}

export async function buyerTickets(
	buyer: ThrowawayUser,
	world: DayMemberWorld
): Promise<BuyerTicket[]> {
	const api = await ApiClient.login(buyer.email, buyer.password);
	const page = await api.get<{ results: BuyerTicket[] }>('/api/dashboard/tickets?page_size=100');
	return page.results.filter((ticket) => ticket.event?.id === world.event.id);
}

export async function ticketOf(
	buyer: ThrowawayUser,
	world: DayMemberWorld,
	person: Person
): Promise<BuyerTicket> {
	const tickets = await buyerTickets(buyer, world);
	const ticket = tickets.find((row) => row.day_member?.email === person.email);
	if (!ticket) throw new Error(`No ticket of the buyer is for ${person.email}`);
	return ticket;
}

/** The tickets that the staff search finds for this text: the person's name or full email. */
export async function staffSearch(world: DayMemberWorld, text: string): Promise<number> {
	const api = await ownerApi(world);
	const page = await api.get<{ results: unknown[] }>(
		`/api/event-admin/${world.event.id}/tickets?search=${encodeURIComponent(text)}`
	);
	return page.results.length;
}

export interface DayRegisterRecord extends RegisterRecord {
	acceptance_method?: 'check_in' | 'check_in_staff' | null;
	accepted_at?: string | null;
	accepted_checkboxes?: Array<{ text?: string; accepted: boolean; accepted_via?: string }> | null;
}

export function dayRegister(world: DayMemberWorld): Promise<DayRegisterRecord[]> {
	return listRegisterEntries(world.org.owner, world.org.slug, 'kind=temporary');
}

export interface DoorAnswer {
	day_member?: {
		state: string;
		full_name: string | null;
		informed: boolean;
		banned: boolean;
		name_check: boolean;
	} | null;
	membership?: unknown;
}

/** What the door reads for a code, before a check-in. */
export async function doorTicket(world: DayMemberWorld, code: string): Promise<DoorAnswer> {
	const api = await ownerApi(world);
	return api.get<DoorAnswer>(`/api/event-admin/${world.event.id}/tickets/${code}`);
}

export async function checkInViaApi(
	world: DayMemberWorld,
	code: string,
	body?: { confirm_person?: boolean; without_membership?: boolean }
): Promise<DoorAnswer> {
	const api = await ownerApi(world);
	return api.post<DoorAnswer>(`/api/event-admin/${world.event.id}/tickets/${code}/check-in`, body);
}

export interface Refusal {
	status: number;
	code?: string;
	tier_id?: string | null;
	index?: number | null;
	full_name?: string;
	detail?: unknown;
	body: string;
}

/** The API refuses the request: give the status and the body. */
export async function refusal(request: Promise<unknown>): Promise<Refusal> {
	try {
		await request;
	} catch (error) {
		if (!(error instanceof ApiError)) throw error;
		const parsed = JSON.parse(error.body) as Partial<Refusal>;
		return { ...parsed, status: error.status, body: error.body };
	}
	throw new Error('The API accepted a request that it must refuse');
}

const run = promisify(execFile);

/**
 * The clean-up of one event, in the backend checkout. `E2E_BACKEND_DIR`
 * overrides the folder; the default is the one of the Makefile.
 */
export async function eraseDayMembers(eventId: string): Promise<string> {
	const cwd = resolve(process.env.E2E_BACKEND_DIR ?? '../revel-backend');
	const { stdout } = await run(
		'uv',
		[
			'run',
			'python',
			'src/manage.py',
			'erase_day_members',
			'--event',
			eventId,
			'--ignore-retention'
		],
		{ cwd, timeout: 90_000 }
	);
	return stdout;
}

/** The text of a PDF, read with pypdf of the backend checkout. `file` is a path to write it to. */
export async function pdfText(pdf: Buffer, file: string): Promise<string> {
	await writeFile(file, pdf);
	const script =
		'import sys, pypdf; r = pypdf.PdfReader(sys.argv[1]); ' +
		'print(r.metadata); print("\\n".join(p.extract_text() for p in r.pages))';
	const cwd = resolve(process.env.E2E_BACKEND_DIR ?? '../revel-backend');
	const args = ['run', 'python', '-c', script, resolve(file)];
	const { stdout } = await run('uv', args, { cwd, timeout: 60_000 });
	return stdout.replace(/\s+/g, ' ');
}

/** `pass.json` of an Apple Wallet pass, which is a zip file. */
export async function walletPassJson(pass: Buffer, file: string): Promise<string> {
	await writeFile(file, pass);
	return (await run('unzip', ['-p', file, 'pass.json'], { timeout: 15_000 })).stdout;
}

/** The organizer cancels one ticket. */
export async function cancelTicket(world: DayMemberWorld, ticketId: string): Promise<void> {
	const api = await ownerApi(world);
	await api.post(`/api/event-admin/${world.event.id}/tickets/${ticketId}/cancel`);
}

export async function cancelEvent(world: DayMemberWorld): Promise<void> {
	const api = await ownerApi(world);
	await api.post(`/api/event-admin/${world.event.id}/actions/update-status/cancelled`);
}

/** Save a picture of an email as a mail program shows it (only with E2E_SCREENSHOT_DIR). */
export async function shotEmail(
	page: Page,
	testInfo: TestInfo,
	name: string,
	message: MailpitMessage
): Promise<void> {
	if (!process.env.E2E_SCREENSHOT_DIR) return;
	const view = await page.context().newPage();
	await view.setContent(message.HTML);
	await shot(view, testInfo, name);
	await view.close();
}

/** A new page signed in as `user`. The caller closes `page.context()`. */
export async function pageFor(browser: Browser, user: ThrowawayUser): Promise<Page> {
	const context = await browser.newContext();
	await authenticateContext(context, user);
	return context.newPage();
}

// --- Page objects ----------------------------------------------------------

/** The person's page (`/day-member-pass`): built. */
export class PassPage {
	constructor(readonly page: Page) {}

	get main(): Locator {
		return this.page.getByRole('main');
	}

	heading(
		name:
			| 'Your ticket'
			| 'Your day membership is confirmed'
			| 'Your data is deleted'
			| 'This ticket is cancelled'
	) {
		return this.page.getByRole('heading', { level: 1, name, exact: true });
	}

	get invalid(): Locator {
		return this.page.getByRole('heading', { name: 'This link is not valid' });
	}

	get qrCode(): Locator {
		return this.page.getByRole('img', { name: 'QR code of your ticket' });
	}

	file(name: 'Download PDF' | 'Add to Apple Wallet' | 'Add to Google Wallet'): Locator {
		return this.main.getByRole('link', { name, exact: true });
	}

	text(value: string): Locator {
		return this.main.getByText(value).first();
	}

	get askDelete(): Locator {
		// A <summary>: it has no role of its own.
		return this.page.locator('summary').filter({ hasText: 'Delete my data' });
	}

	get question(): Locator {
		return this.page.getByRole('heading', { name: 'Delete your data?' });
	}

	get hashNote(): Locator {
		return this.main.getByText(/coded form \(hash\) of your email address/).first();
	}

	get confirmDelete(): Locator {
		return this.page.getByRole('button', { name: 'Yes, delete my data' });
	}

	get keep(): Locator {
		return this.page.getByRole('link', { name: 'Keep my ticket' });
	}
}

/** The name and email fields of one person, with their messages (`PersonFields`). */
export class PersonForm {
	constructor(readonly root: Locator) {}

	get name(): Locator {
		return this.root.getByLabel('Full name', { exact: true });
	}

	get email(): Locator {
		return this.root.getByLabel('Email', { exact: true });
	}

	async fill(person: Person): Promise<void> {
		await this.name.fill(person.fullName);
		await this.email.fill(person.email);
		await expect(this.email).toHaveValue(person.email);
	}

	error(
		kind: 'nameRequired' | 'emailRequired' | 'duplicate' | 'isBuyer' | 'declined' | 'refused'
	): Locator {
		const texts = {
			nameRequired: 'Enter the full name of this person.',
			emailRequired: 'Enter the email of this person.',
			duplicate: 'This email is already on another ticket. Each person needs their own email.',
			isBuyer: 'This is your own email. Enter the email of the other person.',
			declined: 'This person deleted their data. Enter another person.',
			refused:
				'This ticket cannot be bought for this person. They can contact the organizer or buy their own ticket.'
		};
		return this.root.getByText(texts[kind]);
	}
}

/** The checkout sheet with tickets for other people (`CartPersons`). */
export class DayMemberCheckoutPage {
	readonly sheet: CheckoutSheetPage;

	constructor(
		private readonly page: Page,
		private readonly tierName: string
	) {
		this.sheet = new CheckoutSheetPage(page);
	}

	/** Put the tickets in the cart. The sheet opens also for one ticket. */
	async open(path: string, quantity: number, options: { guest?: boolean } = {}): Promise<void> {
		await gotoHydrated(this.page, path);
		if (!options.guest) await waitForClientAuth(this.page);
		await this.sheet.openFromCart(this.tierName, quantity);
	}

	get ownTicket(): Locator {
		return this.sheet.dialog.getByRole('checkbox', { name: 'This ticket is for me' });
	}

	/** The fields of ticket `number` (1-based, as the sheet counts the tickets). */
	person(number: number): PersonForm {
		return new PersonForm(
			this.sheet.dialog.getByRole('group', { name: `Person for ticket ${number}`, exact: true })
		);
	}

	get personGroups(): Locator {
		return this.sheet.dialog.getByRole('group', { name: /^Person for ticket \d+$/ });
	}

	async acceptBoxes(): Promise<void> {
		await new CheckboxGroup(this.sheet.dialog, tierLegend(this.tierName)).tick(HOUSE_RULES);
	}

	async claim(): Promise<void> {
		await this.sheet.confirm('Claim');
	}

	/** Fill the guest's email (the event of `createDayMemberWorld` asks for no name) and wait until the sheet accepts it (bot check). */
	async fillGuest(email: string): Promise<void> {
		const dialog = this.sheet.dialog;
		await expect(async () => {
			await dialog.getByLabel('Email address').fill(email);
			await expect(dialog.getByLabel('Email address')).toHaveValue(email, { timeout: 2_000 });
			await expect(this.sheet.button('Claim')).toBeEnabled({ timeout: 5_000 });
		}).toPass({ timeout: 30_000 });
	}

	get checkYourEmail(): Locator {
		return this.page.getByRole('dialog', { name: 'Check your email!' });
	}

	/** Open an emailed confirmation link; the page has its own "Try Again". */
	async confirmGuestEmail(link: string): Promise<void> {
		await this.page.goto(link);
		await expect(async () => {
			const retry = this.page.getByRole('button', { name: 'Try Again' });
			if (await retry.isVisible()) await retry.click();
			await expect(this.page.getByRole('heading', { name: 'Ticket Confirmed!' })).toBeVisible({
				timeout: 10_000
			});
		}).toPass({ timeout: 45_000 });
	}

	/** Make the request for the Stripe session fail: the reservation stays held. */
	async failPaymentStart(): Promise<void> {
		await this.page.route('**/api/events/reservations/*/checkout-session', (route) =>
			route.abort('failed')
		);
	}

	get paymentError(): Locator {
		return this.sheet.dialog
			.getByRole('alert')
			.filter({ hasText: 'the payment could not be started' });
	}

	/** The names and emails are final after the purchase. */
	get finalNote(): Locator {
		return this.sheet.dialog.getByText(/You cannot change the name and email after the purchase/);
	}

	get lockedNote(): Locator {
		return this.sheet.dialog.getByText(/A payment for these tickets is open/);
	}
}

/** The buyer's tickets in the dashboard, with the person of each ticket. */
export class BuyerTicketsPage {
	readonly dialog: Locator;
	readonly panel: Locator;

	constructor(readonly page: Page) {
		// The title of the ticket window names the person, not "Your Ticket".
		this.dialog = page.getByRole('dialog', {
			name: /^(This ticket is for .+\.|Ticket for another person)$/
		});
		this.panel = this.dialog.getByTestId('ticket-person-panel');
	}

	/**
	 * Open the window of the ticket whose card shows `cardText`:
	 * "This ticket is for {name}." or "Data deleted".
	 */
	async openTicket(cardText: string): Promise<void> {
		await gotoHydrated(this.page, '/dashboard/tickets');
		await waitForClientAuth(this.page);
		await this.page
			.locator('div.group')
			.filter({ hasText: cardText })
			.getByRole('button', { name: 'View ticket and QR code' })
			.click();
		await expect(this.dialog).toBeVisible();
	}

	text(value: string | RegExp): Locator {
		return this.panel.getByText(value);
	}

	/** The buyer can change nothing: the panel has no button and no field. */
	get actions(): Locator {
		return this.panel.locator('button, a, input');
	}
}

/** The tier dialog of the organizer, with the notice about buying for others. */
export class DayMemberTierForm {
	readonly dialog: Locator;

	constructor(private readonly page: Page) {
		this.dialog = page.getByRole('dialog', { name: /Edit Ticket Tier/ });
	}

	async open(world: DayMemberWorld): Promise<void> {
		await gotoHydrated(
			this.page,
			`/org/${world.org.slug}/admin/events/${world.event.id}/edit?tab=ticketing`
		);
		await waitForClientAuth(this.page);
		await this.page.getByRole('button', { name: `Edit ${world.tier.name}` }).click();
		await expect(this.dialog).toBeVisible();
	}

	get maxTickets(): Locator {
		return this.dialog.getByLabel('Max Tickets Per User');
	}

	get notice(): Locator {
		return this.dialog.getByTestId('day-member-notice');
	}

	get noticeHeading(): Locator {
		return this.notice.getByRole('heading', {
			name: 'Read this before you allow more than one ticket'
		});
	}

	get confirmedNote(): Locator {
		return this.dialog.getByTestId('day-member-notice-confirmed');
	}

	confirmNotice(organizationName: string): Locator {
		return this.dialog.getByRole('checkbox', { name: `I confirm this for ${organizationName}.` });
	}

	get missingTick(): Locator {
		return this.notice.getByText('Read the notice and confirm it before you save.');
	}

	get save(): Locator {
		return this.dialog.getByRole('button', { name: 'Save Changes' });
	}
}

/** The door: the scanner, the ticket list, the check-in window and the question. */
export class DoorPage {
	readonly scanner: Locator;
	readonly confirm: Locator;

	constructor(readonly page: Page) {
		this.scanner = page.getByRole('dialog', { name: 'Scan QR Code' });
		this.confirm = page.getByRole('dialog', { name: 'Check In Attendee' });
	}

	async open(world: DayMemberWorld): Promise<void> {
		await gotoHydrated(this.page, `/org/${world.org.slug}/admin/events/${world.event.id}/tickets`);
		await waitForClientAuth(this.page);
	}

	/** Type a code into the scanner. */
	async scan(code: string): Promise<void> {
		await this.page.getByRole('button', { name: 'Scan QR Code to Check In' }).click();
		await this.scanner.getByLabel('Enter ticket code manually').fill(code);
		await this.scanner.getByRole('button', { name: 'Check in' }).click();
	}

	/** Type into the search field of the ticket list. */
	async search(text: string): Promise<void> {
		await this.page.getByPlaceholder('Search by holder name, email, or tier...').fill(text);
	}

	/** The list row (a table row, or a card on phones) of this person. */
	row(fullName: string): Locator {
		return this.page
			.locator('tr, div.md\\:hidden > div.rounded-lg')
			.filter({ hasText: `This ticket is for ${fullName}.` })
			.filter({ visible: true });
	}

	/** "Check In" on the list row of this person. */
	async openFromList(fullName: string): Promise<void> {
		await this.row(fullName).getByRole('button', { name: 'Check In', exact: true }).click();
	}

	async checkIn(): Promise<void> {
		await this.confirm.getByRole('button', { name: 'Check In', exact: true }).click();
	}

	get makesMember(): Locator {
		return this.confirm.getByTestId('checkin-makes-member');
	}

	get bannedWarning(): Locator {
		return this.confirm.getByTestId('door-person-banned');
	}

	/** Any question about a person, whoever it names. */
	get anyQuestion(): Locator {
		return this.page.getByRole('dialog', { name: /^Confirm the name:/ });
	}

	question(fullName: string): Locator {
		return this.page.getByRole('dialog', { name: `Confirm the name: ${fullName}` });
	}

	get confirmPerson(): Locator {
		return this.anyQuestion.getByRole('button', { name: 'Name confirmed, check in' });
	}

	get doNotCheckIn(): Locator {
		return this.anyQuestion.getByRole('button', { name: 'Do not check in' });
	}

	get showTexts(): Locator {
		// A <summary>: it has no role of its own.
		return this.anyQuestion.locator('summary').filter({ hasText: 'Show texts' });
	}

	get notFound(): Locator {
		return this.scanner.getByText('Ticket not found for this event');
	}
}

/** The register entry of one person: the periods and the checkbox answers. */
export class RegisterPersonPage {
	sheet!: Locator;

	constructor(readonly page: Page) {}

	async open(world: DayMemberWorld, fullName: string): Promise<void> {
		await gotoHydrated(this.page, registerPath(world.org.slug, 'day'));
		await waitForClientAuth(this.page);
		this.sheet = await openPersonSheet(this.page, fullName);
	}

	get periods(): Locator {
		return this.sheet.getByTestId('person-periods');
	}

	get acceptance(): Locator {
		return this.sheet.getByTestId('person-period-acceptance');
	}

	async openAnswers(fullName: string): Promise<Locator> {
		await this.sheet.getByTestId('person-period-answers').click();
		const dialog = this.page.getByRole('dialog', { name: `Checkbox answers of ${fullName}` });
		await expect(dialog).toBeVisible();
		return dialog;
	}
}
