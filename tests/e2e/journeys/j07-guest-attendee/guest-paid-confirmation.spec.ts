import { test, expect } from '../../support/fixtures';
import { ApiClient } from '../../support/api';
import {
	approveOnlySubmission,
	attachAdmissionQuestionnaire,
	createTicketTier,
	createTicketedEvent,
	deleteDefaultTier,
	isolatedEmail,
	setOrgInvoicingMode
} from '../../support/factories';
import { CheckoutSheetPage } from '../../support/checkboxes';
import { answerAsGuest } from '../../support/guest-questionnaires';
import { extractLink, waitForEmail } from '../../support/mailpit';
import { gotoHydrated } from '../../support/navigation';
import { PERSONAS } from '../../support/personas';
import {
	completeStripeCheckout,
	expectWebhookEffect,
	requireStripeWebhooks
} from '../../support/stripe';

// J7 (#1267, letsrevel/revel-backend#2118): on an event with questionnaires for
// guests, a guest confirms a paid order by email, and only then pays. Needs
// `stripe listen`. The event is on Org Alpha, the only organization with Stripe,
// so the test deletes its questionnaire: Org Alpha's list must stay short.

test.describe('J7 guest pays after the email confirmation @p1', () => {
	test('confirms, leaves the payment, opens the link again and pays once', async ({ page }) => {
		test.setTimeout(300_000);
		requireStripeWebhooks();
		await setOrgInvoicingMode('hybrid');
		const { owner } = PERSONAS;
		const api = await ApiClient.login(owner.email, owner.password);

		const event = await createTicketedEvent({
			freeTier: false,
			event: { can_attend_without_login: true, accept_guest_questionnaires: true }
		});
		await deleteDefaultTier(event.id);
		const tier = await createTicketTier(event.id, { name: 'Paid Entry', price: '25.00' });
		const questionnaire = await attachAdmissionQuestionnaire(event);
		const email = isolatedEmail('GuestPaid');

		try {
			await answerAsGuest(event, questionnaire.id, owner, {
				email,
				first_name: 'E2E',
				last_name: 'Guest'
			});
			await approveOnlySubmission(owner, questionnaire.id);

			await gotoHydrated(page, event.path);
			const sheet = new CheckoutSheetPage(page);
			await sheet.openFromCart(tier.name, 2);
			const checkEmail = page.getByRole('dialog', { name: 'Check your email!' });
			await sheet.dialog.getByRole('checkbox', { name: 'Request Invoice' }).click();
			await expect(async () => {
				if (await checkEmail.isVisible()) return;
				await sheet.dialog.getByLabel('Email address').fill(email);
				await sheet.dialog.getByLabel('First name').fill('E2E');
				await sheet.dialog.getByLabel('Last name').fill('Guest');
				await sheet.dialog.getByLabel('Name for ticket 1').fill('E2E Guest');
				await sheet.dialog.getByLabel('Name for ticket 2').fill('E2E Friend');
				await sheet.dialog.getByLabel('Legal Name').fill('E2E Guest GmbH');
				await sheet.dialog.locator('#billing-email').fill(email);
				await sheet.confirm('Pay Now');
				await expect(checkEmail).toBeVisible({ timeout: 10_000 });
			}).toPass({ timeout: 60_000 });
			// Nothing is reserved before the click.
			const tickets = (status = '') =>
				api.get<{ results: unknown[] }>(
					`/api/event-admin/${event.id}/tickets?search=${encodeURIComponent(email)}${status}`
				);
			expect((await tickets()).results).toHaveLength(0);

			const message = await waitForEmail({ to: email, subject: 'Confirm your ticket for' });
			const link = extractLink(message, /confirm-action\?token=/);
			await page.goto(link);
			await page.waitForURL(/checkout\.stripe\.com/, { timeout: 45_000 });
			const session = new URL(page.url()).pathname;
			expect((await tickets()).results).toHaveLength(2);

			// The guest leaves the payment and opens the email again: same payment.
			await page.goto(event.path);
			await page.goto(link);
			await page.waitForURL(/checkout\.stripe\.com/, { timeout: 45_000 });
			expect(new URL(page.url()).pathname).toBe(session);
			expect((await tickets()).results).toHaveLength(2);

			await completeStripeCheckout(page);
			await expectWebhookEffect(
				'the two tickets of a guest who paid after the email confirmation to become active',
				async () => {
					expect((await tickets('&status=active')).results).toHaveLength(2);
				},
				{ timeout: 90_000 }
			);

			// The billing data waited with the order: one invoice for both tickets.
			await expect(async () => {
				const invoices = await api.get<{
					results: Array<{ buyer_name: string; total_gross: string }>;
				}>(
					`/api/organization-admin/${event.orgSlug}/attendee-invoices?search=${encodeURIComponent(email)}`
				);
				expect(invoices.results).toHaveLength(1);
				expect(invoices.results[0]).toMatchObject({
					buyer_name: 'E2E Guest GmbH',
					total_gross: '50.00'
				});
			}).toPass({ timeout: 60_000 });

			await page.goto(link);
			await expect(page.getByRole('heading', { name: 'Already confirmed' })).toBeVisible();
			await expect(page.getByRole('button', { name: 'Try Again' })).toHaveCount(0);
		} finally {
			await api.delete(`/api/questionnaires/${questionnaire.id}`);
		}
	});
});
