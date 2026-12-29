import type { Browser, Page } from '@playwright/test';
import { test, expect } from '../../support/fixtures';
import { ApiClient } from '../../support/api';
import {
	createEventSeries,
	createOrganization,
	createSeriesPass,
	createTicketedEvent,
	createTicketTier,
	createVerifiedUser,
	type ThrowawayUser
} from '../../support/factories';
import {
	assertStored,
	type Box,
	type BoxInput,
	CHANGED_NOTICE,
	CheckboxGroup,
	expectNoAxeViolations,
	expectStoredAnswers,
	PASS_LEGEND,
	trackPassCheckouts,
	updateTierCheckboxes
} from '../../support/checkboxes';
import { authenticateContext } from '../../support/session';
import { gotoHydrated, waitForClientAuth } from '../../support/navigation';
import { shot } from '../../support/screenshots';

// J34 (#1610), journey (g): a series pass asks the checkboxes of all its events
// and ticket types in one list, each text once. Offline pass, so no Stripe.

test.use({ screenshot: 'only-on-failure', trace: 'retain-on-failure' });

const HOUSE_RULES = 'I accept the house rules.';
const PHOTOS = 'You may take photos of me at the event.';
const AGE = 'I am at least 18 years old.';

const required = (text: string): BoxInput => ({ text, required: true });
const optional = (text: string): BoxInput => ({ text, required: false });

interface CoveredEvent {
	eventId: string;
	tierId: string;
}

async function coveredEvent(
	owner: ThrowawayUser,
	orgSlug: string,
	seriesId: string,
	eventBoxes: BoxInput[],
	tierBoxes: BoxInput[]
): Promise<CoveredEvent> {
	const event = await createTicketedEvent({
		owner,
		orgSlug,
		freeTier: false,
		event: { event_series_id: seriesId, checkboxes: eventBoxes }
	});
	const tier = await createTicketTier(
		event.id,
		{
			name: 'Pass Entry',
			payment_method: 'free',
			price: '0.00',
			total_quantity: 50,
			checkboxes: tierBoxes
		},
		owner
	);
	return { eventId: event.id, tierId: tier.id };
}

/**
 * A pass over two events. Both events ask the house rules, so the pass asks them
 * once: optional on the first event and required on the second, so required.
 */
async function arrangePass() {
	const org = await createOrganization({ publicVisibility: true });
	const series = await createEventSeries(org.owner, org.slug);
	const first = await coveredEvent(
		org.owner,
		org.slug,
		series.id,
		[optional(HOUSE_RULES)],
		[required(AGE)]
	);
	const second = await coveredEvent(
		org.owner,
		org.slug,
		series.id,
		[required(HOUSE_RULES), optional(PHOTOS)],
		[]
	);
	const pass = await createSeriesPass(org.owner, series.id, {
		payment_method: 'offline',
		price: '10.00',
		tier_links: [first, second].map(({ eventId, tierId }) => ({
			event_id: eventId,
			tier_id: tierId
		}))
	});
	return { owner: org.owner, series, first, second, pass };
}

/** The boxes of the quote by text. Fails on a backend that does not send them. */
async function quoteBoxes(owner: ThrowawayUser, passId: string, expected: BoxInput[]) {
	const api = await ApiClient.login(owner.email, owner.password);
	const quote = await api.get<{ checkboxes?: Box[] }>(`/api/series-passes/${passId}/quote`);
	const byText = (a: BoxInput, b: BoxInput) => a.text.localeCompare(b.text);
	const sorted = [...(quote.checkboxes ?? [])].sort(byText);
	assertStored(sorted, [...expected].sort(byText), 'Series pass quote');
	return quote.checkboxes ?? [];
}

async function openPassDialog(browser: Browser, seriesPath: string, passName: string) {
	const buyer = await createVerifiedUser('PassBoxes');
	const context = await browser.newContext();
	await authenticateContext(context, buyer);
	const page = await context.newPage();
	await gotoHydrated(page, seriesPath);
	await waitForClientAuth(page);
	await expect(page.getByRole('heading', { name: passName })).toBeVisible({ timeout: 15_000 });
	await page.getByRole('button', { name: 'Get season pass' }).click();
	const dialog = page.getByRole('dialog', { name: new RegExp(passName) });
	await expect(dialog).toBeVisible();
	return { buyer, context, page, dialog };
}

async function expectReserved(page: Page): Promise<void> {
	await expect(page.getByText('Season pass reserved!')).toBeVisible({ timeout: 20_000 });
	await page.waitForURL(/\/dashboard\/passes/, { timeout: 20_000 });
}

test.describe('J34 series pass with checkboxes @p1', () => {
	test('one list for all events, each text once, and stored on each ticket', async ({
		browser
	}, testInfo) => {
		test.setTimeout(120_000);
		const { owner, series, first, second, pass } = await arrangePass();
		const union = [required(HOUSE_RULES), required(AGE), optional(PHOTOS)];
		const boxes = await quoteBoxes(owner, pass.id, union);
		const { buyer, context, page, dialog } = await openPassDialog(browser, series.path, pass.name);
		const requests = await trackPassCheckouts(page);
		const list = new CheckboxGroup(dialog, PASS_LEGEND);
		const reserve = dialog.getByRole('button', { name: 'Reserve pass' });

		await list.expectUnticked(3);
		await expectNoAxeViolations(dialog, 'the pass dialog');
		await shot(page, testInfo, '60-pass-unticked', dialog);

		await reserve.click();
		await list.expectMissing(HOUSE_RULES);
		await list.expectMissing(AGE);
		await list.expectNoError(PHOTOS);
		expect(requests).toHaveLength(0);
		await expectNoAxeViolations(dialog, 'the pass dialog with errors');
		await shot(page, testInfo, '61-pass-missing', dialog);

		await list.tick(HOUSE_RULES);
		await list.tick(AGE);
		await shot(page, testInfo, '62-pass-ticked', dialog);
		await reserve.click();
		await expectReserved(page);
		await shot(page, testInfo, '63-pass-success');

		expect(requests).toHaveLength(1);
		expect(requests[0].checkboxes).toEqual(
			boxes.map((box) => ({ id: box.id, accepted: box.text !== PHOTOS }))
		);

		// Each ticket of the pass has the answers of its own event and ticket type.
		const api = await ApiClient.login(owner.email, owner.password);
		const ticketOf = async ({ eventId }: CoveredEvent): Promise<string> => {
			const found = await api.get<{ results: Array<{ id: string }> }>(
				`/api/event-admin/${eventId}/tickets?search=${encodeURIComponent(buyer.email)}`
			);
			expect(found.results).toHaveLength(1);
			return found.results[0].id;
		};
		await expectStoredAnswers(
			first.eventId,
			await ticketOf(first),
			[
				{ text: HOUSE_RULES, accepted: true },
				{ text: AGE, accepted: true }
			],
			owner
		);
		await expectStoredAnswers(
			second.eventId,
			await ticketOf(second),
			[
				{ text: HOUSE_RULES, accepted: true },
				{ text: PHOTOS, accepted: false }
			],
			owner
		);
		await context.close();
	});

	test('a text that changes during the purchase is shown again, unticked', async ({
		browser
	}, testInfo) => {
		test.setTimeout(120_000);
		const { owner, series, first, pass } = await arrangePass();
		const { context, page, dialog } = await openPassDialog(browser, series.path, pass.name);
		const requests = await trackPassCheckouts(page);
		const list = new CheckboxGroup(dialog, PASS_LEGEND);
		const reserve = dialog.getByRole('button', { name: 'Reserve pass' });

		await list.expectUnticked(3);
		await list.tick(HOUSE_RULES);
		await list.tick(AGE);
		await list.tick(PHOTOS);

		const newAge = 'I am at least 21 years old.';
		await updateTierCheckboxes(first.eventId, first.tierId, [required(newAge)], owner);
		const refusal = page.waitForResponse(
			(response) =>
				response.request().method() === 'POST' &&
				new URL(response.url()).pathname === `/api/series-passes/${pass.id}/checkout`
		);
		await reserve.click();
		const response = await refusal;
		expect(response.status(), 'the backend must check the answers (be#2071)').toBe(409);
		expect(await response.json()).toMatchObject({ code: 'checkbox_changed' });

		await expect(dialog.getByRole('alert').filter({ hasText: CHANGED_NOTICE })).toBeVisible();
		await expect(list.box(newAge)).toBeVisible();
		await expect(list.box(AGE)).toHaveCount(0);
		await list.expectUnticked(3);
		await expectNoAxeViolations(dialog, 'the pass dialog after a change');
		await shot(page, testInfo, '64-pass-changed', dialog);

		await list.tick(HOUSE_RULES);
		await list.tick(newAge);
		await reserve.click();
		await expectReserved(page);
		await shot(page, testInfo, '65-pass-changed-success');
		expect(requests).toHaveLength(2);
		await context.close();
	});
});
