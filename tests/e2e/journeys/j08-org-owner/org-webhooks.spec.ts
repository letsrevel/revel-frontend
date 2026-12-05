import { test, expect } from '../../support/fixtures';
import {
	addStaff,
	approveMembershipRequest,
	createOrganization,
	createVerifiedUser,
	requestMembership
} from '../../support/factories';
import { authenticateContext } from '../../support/session';
import { gotoHydrated, waitForClientAuth } from '../../support/navigation';
import { featureEnabled } from '../../support/skip';

// J8.x — org admin Webhooks page (Discord destination CRUD), fully through the
// UI. Self-skips when the backend has WEBHOOKS_ORG_ENABLED off (the default),
// because then the nav link is hidden and the page 404s.
//
// "Send test" is deliberately NOT exercised: it makes a real outbound request.
// Pushover is avoided too: its credential check is online. The Discord URL is
// syntactically valid but fake (the backend checks host + path only).
//
// Isolation: throwaway-owned org per test.

const FAKE_TOKEN = 'e2e-fake-token';
const FAKE_URL = `https://discord.com/api/webhooks/123456789012345678/${FAKE_TOKEN}`;

test.describe('J8 org webhooks @p1', () => {
	test.beforeEach(async () => {
		test.skip(
			!(await featureEnabled('org_webhooks')),
			'org_webhooks flag off in the test backend (WEBHOOKS_ORG_ENABLED)'
		);
	});

	test('owner creates, edits, disables, enables and deletes a Discord destination', async ({
		browser
	}) => {
		test.setTimeout(120_000);
		const org = await createOrganization();
		const context = await browser.newContext();
		await authenticateContext(context, org.owner);
		const page = await context.newPage();

		// Nav link on the admin dashboard leads to the (empty) list.
		await gotoHydrated(page, `/org/${org.slug}/admin`);
		await waitForClientAuth(page);
		await page.getByRole('link', { name: 'Webhooks' }).first().click();
		await expect(page).toHaveURL(new RegExp(`/org/${org.slug}/admin/webhooks$`));
		await expect(page.getByRole('heading', { name: 'No destinations yet' })).toBeVisible({
			timeout: 15_000
		});

		// Create.
		await page.getByRole('link', { name: 'Add destination' }).first().click();
		await expect(page).toHaveURL(/\/webhooks\/new$/);
		await page.getByRole('radio', { name: /Discord/ }).check();
		await page.getByLabel('Name', { exact: true }).fill('E2E Discord');
		await page.locator('#webhook-discord-url').fill(FAKE_URL);
		await page.getByLabel('Ticket sold').check();
		await page.getByRole('button', { name: 'Create destination' }).click();

		// Back on the list: the card shows the name and a masked hint, never the token.
		await expect(page).toHaveURL(new RegExp(`/org/${org.slug}/admin/webhooks$`), {
			timeout: 15_000
		});
		const card = page.getByTestId('destination-card');
		await expect(card.getByRole('heading', { name: 'E2E Discord' })).toBeVisible();
		await expect(card.getByTestId('target-hint')).toBeVisible();
		expect(await page.content()).not.toContain(FAKE_TOKEN);

		// Edit: the credential field is write-only (empty); change the name only.
		await card.getByRole('link', { name: /^Edit/ }).click();
		await expect(page).toHaveURL(/\/webhooks\/[^/]+$/);
		await expect(page.locator('#webhook-discord-url')).toHaveValue('');
		await page.getByLabel('Name', { exact: true }).fill('E2E Discord renamed');
		await page.getByRole('button', { name: 'Save changes' }).click();
		// Saving keeps the user on the edit page: check the confirmation and the new title,
		// then use the Back link to reach the list.
		await expect(page.getByText('Changes saved.').first()).toBeVisible({ timeout: 15_000 });
		await expect(page.getByRole('heading', { name: 'E2E Discord renamed' })).toBeVisible();
		await page.getByRole('link', { name: 'Back to webhooks' }).first().click();
		await expect(page).toHaveURL(new RegExp(`/org/${org.slug}/admin/webhooks$`), {
			timeout: 15_000
		});
		await expect(card.getByRole('heading', { name: 'E2E Discord renamed' })).toBeVisible();
		expect(await page.content()).not.toContain(FAKE_TOKEN);

		// Disable, then enable: the badge text follows.
		await expect(card.getByText('Active', { exact: true })).toBeVisible();
		await card.getByRole('button', { name: /^Disable/ }).click();
		await expect(card.getByText('Disabled by you', { exact: true })).toBeVisible({
			timeout: 15_000
		});
		await card.getByRole('button', { name: /^Enable/ }).click();
		await expect(card.getByText('Active', { exact: true })).toBeVisible({ timeout: 15_000 });

		// Delete through the confirmation dialog: the empty state returns.
		await card.getByRole('button', { name: /^Delete/ }).click();
		const dialog = page.getByRole('dialog', { name: 'Delete E2E Discord renamed?' });
		await expect(dialog).toBeVisible();
		await dialog.getByRole('button', { name: 'Delete destination' }).click();
		await expect(page.getByRole('heading', { name: 'No destinations yet' })).toBeVisible({
			timeout: 15_000
		});

		await context.close();
	});

	test('staff without manage_webhooks see no nav link and get a 403', async ({ browser }) => {
		test.setTimeout(120_000);
		const org = await createOrganization({ acceptMembershipRequests: true });
		const staffer = await createVerifiedUser('NoWebhooksStaff');
		const request = await requestMembership(staffer, org.slug);
		await approveMembershipRequest(org.owner, org.slug, request.id, org.defaultTierId);
		await addStaff(org.owner, org.slug, staffer.email, {
			view_organization_details: true,
			manage_webhooks: false
		});

		const context = await browser.newContext();
		await authenticateContext(context, staffer);
		const page = await context.newPage();

		await gotoHydrated(page, `/org/${org.slug}/admin`);
		await waitForClientAuth(page);
		await expect(page.getByRole('link', { name: 'Webhooks' })).toHaveCount(0);

		await page.goto(`/org/${org.slug}/admin/webhooks`);
		await expect(page.getByRole('heading', { name: 'Access Denied' })).toBeVisible({
			timeout: 15_000
		});

		await context.close();
	});
});
