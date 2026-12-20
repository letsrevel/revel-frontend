import type { Page } from '@playwright/test';
import { test, expect } from '../../support/fixtures';
import { ApiClient } from '../../support/api';
import {
	createOrganization,
	createSubscriptionPlan,
	uniqueEmail,
	uniqueName,
	type CreatedOrg
} from '../../support/factories';
import { fillRegistrationForm } from '../../support/auth-forms';
import { extractLink, openVerificationLink, waitForEmail } from '../../support/mailpit';
import { authenticateContext } from '../../support/session';
import { gotoHydrated, waitForClientAuth } from '../../support/navigation';
import { featureEnabled } from '../../support/skip';
import {
	claimPathFromLink,
	createRegisterEntry,
	inviteRegisterEntry,
	openPersonSheet,
	registerPath
} from '../../support/member-register';

// Account-less subscriptions (FE #1523, backend v3.24 #1874).
//
// Staff with manage_members + manage_subscriptions can open an OFFLINE-plan
// subscription on a member-register entry that has NO account, from the person
// sheet (Members > People). The backend route answers 404 unless the server runs
// with FEATURE_ACCOUNTLESS_SUBSCRIPTIONS=True, and the UI follows
// `GET /api/version` -> `features.accountless_subscriptions`.
//
// FLAG-DEPENDENT RUNS: the default e2e backend has the flag OFF. So:
//   - the journey test runs ONLY in a flag-ON run (it self-skips otherwise, with
//     an explicit reason; the skip is confined to this file);
//   - the flag-off test runs ONLY when the flag is OFF, i.e. in the normal suite.
// Exactly one of the two runs on any backend.

const STRONG_PASSWORD = 'E2e-test-Pass!123';

interface SubscriptionRow {
	id: string;
	user_id: string | null;
	record_id: string | null;
	plan: { id: string };
}

interface PaymentRow {
	id: string;
	amount: string;
	status?: string;
}

/** The org's subscriptions on `planId`, read as the owner through the API. */
async function subscriptionsOnPlan(org: CreatedOrg, planId: string): Promise<SubscriptionRow[]> {
	const api = await ApiClient.login(org.owner.email, org.owner.password);
	const page = await api.get<{ results: SubscriptionRow[] }>(
		`/api/organization-admin/${org.slug}/subscriptions?page_size=100`
	);
	return page.results.filter((s) => s.plan.id === planId);
}

async function paymentsOf(org: CreatedOrg, subId: string): Promise<PaymentRow[]> {
	const api = await ApiClient.login(org.owner.email, org.owner.password);
	const page = await api.get<{ results: PaymentRow[] }>(
		`/api/organization-admin/${org.slug}/subscriptions/${subId}/payments?page_size=100`
	);
	return page.results;
}

/** Open the owner's People tab with a fresh context; caller closes the context. */
async function openPeopleAsOwner(
	browser: import('@playwright/test').Browser,
	org: CreatedOrg
): Promise<{ page: Page; close: () => Promise<void> }> {
	const context = await browser.newContext();
	await authenticateContext(context, org.owner);
	const page = await context.newPage();
	await gotoHydrated(page, registerPath(org.slug));
	await waitForClientAuth(page);
	return { page, close: () => context.close() };
}

test.describe('J31 account-less subscription on a register entry @p1', () => {
	test('add a subscription to an entry with no account, then it follows the account after the claim', async ({
		browser
	}) => {
		test.skip(
			!(await featureEnabled('accountless_subscriptions')),
			'Backend runs without FEATURE_ACCOUNTLESS_SUBSCRIPTIONS=True (features.accountless_subscriptions is false in /api/version); this journey needs a flag-on backend.'
		);
		test.setTimeout(300_000);

		const org = await createOrganization();
		const plan = await createSubscriptionPlan(org.owner, org.slug, org.defaultTierId, {
			name: uniqueName('Offline Plan'),
			price: '10.00',
			currency: 'EUR',
			payment_method: 'offline'
		});
		const personName = uniqueName('Nobody');
		const invitedEmail = uniqueEmail('Invited');
		const claimerEmail = uniqueEmail('Claimer');
		const record = await createRegisterEntry(org.owner, org.slug, {
			fullName: personName,
			email: invitedEmail,
			tierId: org.defaultTierId
		});

		// 1. Staff adds the subscription from the person sheet.
		const owner = await openPeopleAsOwner(browser, org);
		try {
			const page = owner.page;
			const sheet = await openPersonSheet(page, personName);
			const add = sheet.getByTestId('person-manage-subscription');
			await expect(add).toHaveText(/Add subscription/, { timeout: 15_000 });
			await add.click();

			const create = page.getByRole('dialog', { name: 'Create subscription' });
			await expect(create).toBeVisible();
			await expect(create.getByTestId('subscription-fixed-record')).toHaveText(personName);
			await expect(create.getByTestId('subscription-accountless-note')).toContainText(
				'This entry has no account.'
			);
			await create.locator('#sub-plan').selectOption({ value: plan.id });
			await create.locator('#sub-initial').click();
			await create.locator('#sub-amt').fill('10');
			await create.getByRole('button', { name: 'Create', exact: true }).click();
			await expect(create).toBeHidden({ timeout: 20_000 });

			// 2. The drawer opens on the new subscription.
			const drawer = page
				.getByRole('dialog')
				.filter({ has: page.getByRole('button', { name: 'Record payment' }) });
			await expect(drawer).toBeVisible({ timeout: 15_000 });
			await expect(drawer.getByText(personName)).toBeVisible();
			await expect(drawer.getByText('No account')).toBeVisible();
			await expect(drawer.getByText(plan.name)).toBeVisible();
			// Pause and Change plan need an account, so they are not offered.
			await expect(drawer.getByRole('button', { name: 'Pause', exact: true })).toHaveCount(0);
			await expect(drawer.getByRole('button', { name: 'Change plan' })).toHaveCount(0);
			await expect(drawer.getByTestId('subscription-change-plan')).toHaveCount(0);

			// 3. A second payment recorded from the drawer.
			await drawer.getByRole('button', { name: 'Record payment' }).click();
			const record2 = page.getByRole('dialog', { name: 'Record payment' });
			await record2.locator('#rp-amt').fill('10');
			await record2.getByRole('button', { name: 'Record payment', exact: true }).click();
			await expect(record2).toBeHidden({ timeout: 20_000 });
		} finally {
			await owner.close();
		}

		// Backend truth: account-less (user null, record = entry), two payments.
		const before = await subscriptionsOnPlan(org, plan.id);
		expect(before).toHaveLength(1);
		expect(before[0].user_id).toBeNull();
		expect(before[0].record_id).toBe(record.id);
		const paymentsBefore = await paymentsOf(org, before[0].id);
		await expect.poll(async () => (await paymentsOf(org, before[0].id)).length).toBe(2);
		const paymentIdsBefore = paymentsBefore.map((p) => p.id);

		// 4. Invite, then claim with a NEW account (a different email than invited).
		await inviteRegisterEntry(org.owner, org.slug, record.id);
		const invite = await waitForEmail({ to: invitedEmail });
		const claimPath = claimPathFromLink(extractLink(invite, /\/member-invite\//));

		const visitor = await browser.newContext();
		const vpage = await visitor.newPage();
		try {
			await gotoHydrated(vpage, claimPath);
			await expect(vpage.getByTestId('member-invite-entry')).toHaveText(personName);
			await vpage.getByRole('link', { name: 'Create account' }).click();
			await vpage.waitForURL(/\/register\?.*returnUrl=/);
			await fillRegistrationForm(vpage, claimerEmail, STRONG_PASSWORD, {
				startAt: `${new URL(vpage.url()).pathname}${new URL(vpage.url()).search}`
			});
			await vpage.getByRole('button', { name: 'Create your account' }).click();
			await vpage.waitForURL(/\/register\/check-email/);
			const verification = await waitForEmail({ to: claimerEmail });
			await openVerificationLink(vpage, extractLink(verification, /token=/));
			await vpage.waitForURL(/\/member-invite\//);
			await waitForClientAuth(vpage);
			await vpage.getByRole('button', { name: 'Link to my account' }).click();
			await expect(vpage.getByRole('heading', { name: 'Membership linked' })).toBeVisible({
				timeout: 20_000
			});
		} finally {
			await visitor.close();
		}

		// 5. The subscription and its payments moved to the new account.
		await expect
			.poll(async () => (await subscriptionsOnPlan(org, plan.id))[0]?.user_id, { timeout: 20_000 })
			.not.toBeNull();
		const after = await subscriptionsOnPlan(org, plan.id);
		expect(after).toHaveLength(1);
		expect(after[0].id).toBe(before[0].id);
		const paymentIdsAfter = (await paymentsOf(org, after[0].id)).map((p) => p.id);
		expect(paymentIdsAfter.sort()).toEqual(paymentIdsBefore.sort());

		// The sheet no longer treats the person as account-less.
		const staff = await openPeopleAsOwner(browser, org);
		try {
			const sheet = await openPersonSheet(staff.page, personName);
			await expect(sheet.getByTestId('person-manage-subscription')).toHaveText(
				/Manage subscription/,
				{ timeout: 15_000 }
			);
		} finally {
			await staff.close();
		}
	});

	test('with the flag off, an entry with no account offers no Add subscription', async ({
		browser
	}) => {
		// The default e2e backend has the flag OFF, so this runs in the normal
		// suite; in a flag-on run it skips and the journey above covers the UI.
		test.skip(
			await featureEnabled('accountless_subscriptions'),
			'Backend has features.accountless_subscriptions on; the flag-off assertion only applies to a flag-off backend.'
		);
		test.setTimeout(120_000);

		const org = await createOrganization();
		await createSubscriptionPlan(org.owner, org.slug, org.defaultTierId, {
			name: uniqueName('Offline Plan'),
			price: '10.00',
			currency: 'EUR',
			payment_method: 'offline'
		});
		const personName = uniqueName('Nobody');
		await createRegisterEntry(org.owner, org.slug, {
			fullName: personName,
			tierId: org.defaultTierId
		});

		const owner = await openPeopleAsOwner(browser, org);
		try {
			const sheet = await openPersonSheet(owner.page, personName);
			// Wait for the membership section to render before asserting an absence.
			await expect(sheet.getByTestId('person-membership')).toBeVisible({ timeout: 15_000 });
			await expect(sheet.getByTestId('person-manage-subscription')).toHaveCount(0);
			await expect(sheet.getByRole('button', { name: 'Add subscription' })).toHaveCount(0);
		} finally {
			await owner.close();
		}
	});
});
