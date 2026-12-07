import { test, expect } from '../../support/fixtures';
import {
	createOrganization,
	createVerifiedUser,
	uniqueEmail,
	type CreatedOrg,
	type ThrowawayUser
} from '../../support/factories';
import { ApiClient } from '../../support/api';
import { extractLink, waitForEmail } from '../../support/mailpit';
import { gotoHydrated, waitForClientAuth } from '../../support/navigation';
import { pageAs } from '../../support/session';
import { featureEnabled } from '../../support/skip';
import type { Page } from '@playwright/test';

// J33.x — organization ownership transfer (FE #1374, BE #1668): the owner starts a
// transfer, confirms it from the email link, the recipient accepts or declines from
// the offer link, and either side cancels. Plus the attendee name sharing toggle
// (FE #1371) on /account/privacy.
//
// The transfer describe self-skips when the backend has FEATURE_ORGANIZATION_TRANSFER
// off (the default): `/api/version` then reports `features.ownership_transfer: false`,
// the settings link card is hidden and the pages 404. The name sharing describe
// self-skips when `features.org_webhooks` is false: the switch is hidden behind that
// flag (FE #1386).
//
// The transfer is never allowed to complete (that needs the 48 h cooling-off and a
// beat task), so every journey ends in cancel or decline and leaves the org owned
// by its throwaway owner. Isolation: throwaway-owned orgs, a throwaway recipient.
// The recipient must not own an organization (the backend allows one per owner), so
// it is a plain verified user, never a seeded persona.

const OWNER_NAME_REGEX = /Waiting for the owner to confirm/;

/** Path + query of a link from an email, so it opens on the E2E frontend. */
function localPath(link: string): string {
	const url = new URL(link);
	return `${url.pathname}${url.search}`;
}

async function startTransferViaUi(page: Page, org: CreatedOrg, recipient: ThrowawayUser) {
	await gotoHydrated(page, `/org/${org.slug}/admin/settings/ownership-transfer`);
	await waitForClientAuth(page);
	await page.getByLabel('Email address of the new owner').fill(recipient.email);
	await page.getByLabel('Repeat the email address').fill(recipient.email);
	await page.getByRole('radio', { name: /I stay as a staff member/ }).click();
	await page.getByLabel('Your password').fill(org.owner.password);
	await page.getByRole('checkbox', { name: /I have read this and I understand it/ }).click();
	await page.getByRole('button', { name: 'Start the transfer' }).click();
	await expect(page.getByTestId('transfer-status-card')).toBeVisible({ timeout: 20_000 });
	// The start button is gone: keyboard focus lands on the result, not the page body.
	await expect(page.getByTestId('transfer-status-message')).toBeFocused();
}

/** Open the emailed confirm link as the owner and confirm; waits for the success text. */
async function confirmFromEmail(page: Page, org: CreatedOrg) {
	const mail = await waitForEmail({
		to: org.owner.email,
		subject: `Confirm the ownership transfer of ${org.name}`
	});
	await gotoHydrated(page, localPath(extractLink(mail, /\/ownership-transfer\/confirm/)));
	await page.getByRole('button', { name: 'Confirm the transfer' }).click();
	await expect(page.getByRole('heading', { name: 'The transfer is confirmed' })).toBeVisible({
		timeout: 20_000
	});
}

async function openOfferAsRecipient(page: Page, org: CreatedOrg, recipient: ThrowawayUser) {
	const mail = await waitForEmail({
		to: recipient.email,
		subject: `You are offered the ownership of ${org.name}`
	});
	await gotoHydrated(page, localPath(extractLink(mail, /\/ownership-transfer\/offer/)));
	await waitForClientAuth(page);
	await expect(page.getByText(org.name).first()).toBeVisible();
}

test.describe('J33 ownership transfer @p1', () => {
	test.describe.configure({ mode: 'serial' });

	let org: CreatedOrg;
	let recipient: ThrowawayUser;

	test.beforeAll(async () => {
		if (!(await featureEnabled('ownership_transfer'))) return;
		org = await createOrganization();
		recipient = await createVerifiedUser('TransferRecipient', {
			email: uniqueEmail('transfer-recipient')
		});
	});

	test.beforeEach(async () => {
		test.skip(
			!(await featureEnabled('ownership_transfer')),
			'ownership_transfer flag off in the test backend (FEATURE_ORGANIZATION_TRANSFER)'
		);
	});

	// Best-effort: never let a leftover open transfer block a re-run on the same org.
	test.afterAll(async () => {
		if (!org) return;
		try {
			const api = await ApiClient.login(org.owner.email, org.owner.password);
			await api.request('DELETE', `/api/organization-admin/${org.slug}/ownership-transfer`);
		} catch {
			// No open transfer (404), or already cancelled: nothing to clean up.
		}
	});

	test('owner starts a transfer and sees it waiting for confirmation', async ({ browser }) => {
		test.setTimeout(120_000);
		const page = await pageAs(browser, org.owner);

		// Entry point: the link card on the org settings page.
		await gotoHydrated(page, `/org/${org.slug}/admin/settings`);
		await waitForClientAuth(page);
		await page.getByRole('link', { name: 'Go to the transfer page' }).click();
		await expect(page).toHaveURL(new RegExp(`/org/${org.slug}/admin/settings/ownership-transfer$`));

		await startTransferViaUi(page, org, recipient);
		const card = page.getByTestId('transfer-status-card');
		await expect(card.getByText(OWNER_NAME_REGEX)).toBeVisible();
		await expect(card.getByText(recipient.email)).toBeVisible();
		await expect(card.getByRole('button', { name: 'Cancel the transfer' })).toBeVisible();
		await page.context().close();
	});

	test('owner confirms the transfer from the emailed link', async ({ browser }) => {
		test.setTimeout(120_000);
		const page = await pageAs(browser, org.owner);
		await confirmFromEmail(page, org);

		// The owner page now shows the offered state.
		await gotoHydrated(page, `/org/${org.slug}/admin/settings/ownership-transfer`);
		await expect(
			page.getByTestId('transfer-status-card').getByText('Offered', { exact: true })
		).toBeVisible({
			timeout: 15_000
		});
		await page.context().close();
	});

	test('recipient accepts the offer and sees it on the transfers list', async ({ browser }) => {
		test.setTimeout(120_000);
		const page = await pageAs(browser, recipient);
		await openOfferAsRecipient(page, org, recipient);

		// The offer states what stays with the organization.
		await expect(
			page.getByText(/connected Stripe account, VAT number and billing details/)
		).toBeVisible();
		await page
			.getByRole('checkbox', {
				name: 'I read what stays with the organization and I understand it.'
			})
			.click();
		await page.getByRole('button', { name: 'Accept the offer' }).click();
		await expect(page.getByRole('heading', { name: 'You accepted the offer' })).toBeVisible({
			timeout: 20_000
		});
		await expect(page.getByRole('heading', { name: 'You accepted the offer' })).toBeFocused();

		await gotoHydrated(page, '/account/ownership-transfers');
		const row = page.getByTestId('incoming-transfer').filter({ hasText: org.name });
		await expect(row).toBeVisible({ timeout: 15_000 });
		// "Accepted" once completes_at is set, "Accepted, waiting" before the notice arrives.
		await expect(row.getByTestId('status-badge')).toHaveText(/^\s*Accepted/);
		await page.context().close();
	});

	test('recipient cancels the accepted transfer and the owner can start again', async ({
		browser
	}) => {
		test.setTimeout(120_000);
		const page = await pageAs(browser, recipient);
		await gotoHydrated(page, '/account/ownership-transfers');
		await waitForClientAuth(page);
		const row = page.getByTestId('incoming-transfer').filter({ hasText: org.name });
		await row.getByRole('button', { name: 'Cancel the transfer' }).click();

		const dialog = page.getByRole('dialog', { name: 'Cancel this transfer?' });
		await expect(dialog).toBeVisible();
		await dialog.getByRole('button', { name: 'Cancel the transfer' }).click();
		const cancelled = page.getByText(`The transfer of ${org.name} is cancelled.`);
		await expect(cancelled).toBeVisible({ timeout: 15_000 });
		// The cancel button is gone with its row: focus lands on the result.
		await expect(cancelled).toBeFocused();

		// Owner side: no open transfer, so the start form is back.
		const ownerPage = await pageAs(browser, org.owner);
		await gotoHydrated(ownerPage, `/org/${org.slug}/admin/settings/ownership-transfer`);
		await expect(ownerPage.getByRole('button', { name: 'Start the transfer' })).toBeVisible({
			timeout: 15_000
		});
		await expect(ownerPage.getByTestId('transfer-status-card')).toHaveCount(0);
		await page.context().close();
		await ownerPage.context().close();
	});

	test('recipient declines an offer and the owner has no open transfer', async ({ browser }) => {
		test.setTimeout(180_000);
		// Own org: the first org's earlier emails must not satisfy these waits.
		const declineOrg = await createOrganization();
		const ownerPage = await pageAs(browser, declineOrg.owner);
		await startTransferViaUi(ownerPage, declineOrg, recipient);
		await confirmFromEmail(ownerPage, declineOrg);

		const page = await pageAs(browser, recipient);
		await openOfferAsRecipient(page, declineOrg, recipient);
		await page.getByRole('button', { name: 'Decline the offer' }).click();
		const dialog = page.getByRole('dialog', { name: 'Decline the offer?' });
		await expect(dialog).toBeVisible();
		await dialog.getByRole('button', { name: 'Decline the offer' }).click();
		await expect(page.getByRole('heading', { name: 'You declined the offer' })).toBeVisible({
			timeout: 20_000
		});
		await expect(page.getByRole('heading', { name: 'You declined the offer' })).toBeFocused();

		await gotoHydrated(ownerPage, `/org/${declineOrg.slug}/admin/settings/ownership-transfer`);
		await expect(ownerPage.getByRole('button', { name: 'Start the transfer' })).toBeVisible({
			timeout: 15_000
		});
		await expect(ownerPage.getByTestId('transfer-status-card')).toHaveCount(0);
		await page.context().close();
		await ownerPage.context().close();
	});
});

test.describe('J33 attendee name sharing @p2', () => {
	test.beforeEach(async () => {
		test.skip(
			!(await featureEnabled('org_webhooks')),
			'org_webhooks flag off in the test backend: the name sharing switch is hidden'
		);
	});

	test('user switches name sharing off, it persists, then switches it on again', async ({
		browser
	}) => {
		test.setTimeout(90_000);
		// Throwaway user: a persona's privacy choice would leak into parallel specs.
		const user = await createVerifiedUser('NameSharing');
		const page = await pageAs(browser, user);
		await gotoHydrated(page, '/account/privacy');
		await waitForClientAuth(page);

		const section = page.getByTestId('attendee-name-sharing');
		const checkbox = section.getByRole('checkbox', { name: 'Let organizations receive my name' });
		const save = section.getByRole('button', { name: 'Save choice' });

		// Normalise to "on" first so the flow is the same whatever the default is.
		await expect(checkbox).toBeVisible();
		if ((await checkbox.getAttribute('aria-checked')) !== 'true') {
			await checkbox.click();
			await save.click();
			await expect(section.getByText('Saved. Organizations can receive your name.')).toBeVisible();
		}

		await checkbox.click();
		await expect(checkbox).toHaveAttribute('aria-checked', 'false');
		await save.click();
		await expect(section.getByText('Saved. Organizations do not receive your name.')).toBeVisible({
			timeout: 15_000
		});

		await page.reload();
		await page.locator('body[data-hydrated="true"]').waitFor({ state: 'attached' });
		await expect(
			page
				.getByTestId('attendee-name-sharing')
				.getByRole('checkbox', { name: 'Let organizations receive my name' })
		).toHaveAttribute('aria-checked', 'false');

		// Restore.
		await page
			.getByTestId('attendee-name-sharing')
			.getByRole('checkbox', { name: 'Let organizations receive my name' })
			.click();
		await page
			.getByTestId('attendee-name-sharing')
			.getByRole('button', { name: 'Save choice' })
			.click();
		await expect(
			page
				.getByTestId('attendee-name-sharing')
				.getByText('Saved. Organizations can receive your name.')
		).toBeVisible({ timeout: 15_000 });
		await page.context().close();
	});
});
