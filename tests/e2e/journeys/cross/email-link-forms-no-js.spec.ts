import { randomBytes } from 'node:crypto';
import type { Browser, Page, Request } from '@playwright/test';
import type { OwnershipTransferStartSchema } from '../../../../src/lib/api/generated/types.gen';
import { test, expect } from '../../support/fixtures';
import { ApiClient } from '../../support/api';
import {
	createOrganization,
	createVerifiedUser,
	uniqueEmail,
	uniqueName,
	type CreatedOrg,
	type ThrowawayUser
} from '../../support/factories';
import { extractLink, waitForEmail } from '../../support/mailpit';
import {
	claimPathFromLink,
	createRegisterEntry,
	inviteRegisterEntry
} from '../../support/member-register';
import { authenticateContext, type Credentials } from '../../support/session';
import { featureEnabled } from '../../support/skip';

// Pages opened from an email link (FE #1576): their forms must work as native
// POSTs with scripts off, the page's referrer policy must keep the real Origin
// (a policy that sends `Origin: null` makes SvelteKit refuse the POST), and no
// request may carry the link's token in its Referer.
//
// Never use gotoHydrated or waitForClientAuth here: with scripts off the app
// never hydrates.

/** A long, distinctive token no backend will accept, unique per test run. */
function junkToken(label: string): string {
	return `e2ejunk-${label}-${randomBytes(24).toString('hex')}`;
}

interface SentRequest {
	url: string;
	referer: string | undefined;
}

async function sentRequest(request: Request): Promise<SentRequest> {
	const headers = await request.allHeaders();
	return { url: request.url(), referer: headers.referer };
}

interface EmailLinkForm {
	/** Path (and query) of the emailed link. */
	path: string;
	/** The secret in the link: it must never appear in a Referer. */
	token: string;
	/** Accessible name of the form's submit button. */
	submit: string;
	/** Signed-in visitor; omit for an anonymous one. */
	who?: Credentials;
	/** Fill the form before the click (native controls only). */
	fill?: (page: Page) => Promise<void>;
	/** Assert that the page SHOWS the result of the action. */
	result: (page: Page) => Promise<void>;
}

/** Open an emailed link with scripts off, submit its form once and check the exchange. */
async function submitWithoutScripts(browser: Browser, form: EmailLinkForm): Promise<void> {
	const context = await browser.newContext({ javaScriptEnabled: false });
	try {
		if (form.who) await authenticateContext(context, form.who);
		const page = await context.newPage();
		const sent: Promise<SentRequest>[] = [];
		page.on('request', (request) => sent.push(sentRequest(request)));

		const document = await page.goto(form.path);
		expect(document?.headers()['referrer-policy']).toBe('strict-origin');
		expect(document?.headers()['cache-control']).toContain('no-store');
		const origin = new URL(page.url()).origin;

		await form.fill?.(page);
		const posted = page.waitForResponse((response) => response.request().method() === 'POST');
		await page.getByRole('button', { name: form.submit, exact: true }).click();
		const response = await posted;

		expect(response.status()).not.toBe(403);
		expect(response.status()).toBeLessThan(500);
		const postHeaders = await response.request().allHeaders();
		expect(postHeaders.origin).toBe(origin);
		// Proves the Referer check below is not vacuous: the policy does send one.
		expect(postHeaders.referer).toBe(`${origin}/`);

		await form.result(page);
		await page.waitForLoadState('load');

		const requests = await Promise.all(sent);
		expect(requests.length).toBeGreaterThan(1);
		const leaks = requests.filter((request) => request.referer?.includes(form.token));
		expect(
			leaks.map((request) => new URL(request.url).pathname),
			'requests that carried the token in their Referer'
		).toEqual([]);
	} finally {
		await context.close();
	}
}

test.describe('email link forms with scripts off @p1', () => {
	test('verify: a refused token shows the action error', async ({ browser }) => {
		const token = junkToken('verify');
		await submitWithoutScripts(browser, {
			path: `/verify?token=${token}`,
			token,
			submit: 'Continue',
			result: async (page) => {
				await expect(page.getByRole('heading', { name: 'Verification failed' })).toBeVisible();
				await expect(page.getByText('Invalid or expired verification token')).toBeVisible();
			}
		});
	});

	test('confirm email change: a refused token shows the action error', async ({ browser }) => {
		const token = junkToken('email-change');
		await submitWithoutScripts(browser, {
			path: `/account/confirm-email-change?token=${token}`,
			token,
			submit: 'Confirm change',
			result: async (page) => {
				await expect(
					page
						.getByRole('alert')
						.filter({ hasText: 'This link is not valid. Start the email change again.' })
				).toBeVisible();
				await expect(page.getByRole('heading', { name: 'Invalid link' })).toHaveCount(0);
			}
		});
	});

	test('sign-in hand-off: a refused token ends on the login error', async ({ browser }) => {
		const token = junkToken('oidc');
		await submitWithoutScripts(browser, {
			path: `/auth/callback?token=${token}`,
			token,
			submit: 'Continue signing in',
			result: async (page) => {
				await expect(page).toHaveURL(/\/login\?error=oidc_state$/);
				await expect(
					page.getByRole('alert').filter({
						hasText: 'That sign-in attempt expired or was invalid. Please try again.'
					})
				).toBeVisible();
			}
		});
	});

	test('member invite: a signed-in claimer links the membership', async ({ browser }) => {
		test.setTimeout(180_000);
		const org = await createOrganization();
		const claimer = await createVerifiedUser('NoScriptClaimer');
		const invitedEmail = uniqueEmail('Invited');
		const record = await createRegisterEntry(org.owner, org.slug, {
			fullName: uniqueName('Invitee'),
			email: invitedEmail,
			tierId: org.defaultTierId
		});
		await inviteRegisterEntry(org.owner, org.slug, record.id);
		const invite = await waitForEmail({ to: invitedEmail });
		const path = claimPathFromLink(extractLink(invite, /\/member-invite\//));
		const token = new URL(path, 'http://localhost').pathname.split('/').filter(Boolean).pop();
		if (!token) throw new Error('The invitation link has no token');

		await submitWithoutScripts(browser, {
			path,
			token,
			who: claimer,
			submit: 'Link to my account',
			result: async (page) => {
				await expect(page.getByRole('heading', { name: 'Membership linked' })).toBeVisible();
			}
		});
	});
});

/** The token of the ownership transfer link emailed to `to`, and the link's path. */
async function transferLink(
	to: string,
	subject: string,
	pattern: RegExp
): Promise<{ path: string; token: string }> {
	const mail = await waitForEmail({ to, subject });
	const url = new URL(extractLink(mail, pattern));
	const token = url.searchParams.get('token');
	if (!token) throw new Error(`No token in the link of "${subject}"`);
	return { path: `${url.pathname}${url.search}`, token };
}

/** Start and confirm a transfer through the API; resolves with the offer link. */
async function arrangeOffer(
	owner: ApiClient,
	org: CreatedOrg,
	recipient: ThrowawayUser
): Promise<{ path: string; token: string }> {
	const start: OwnershipTransferStartSchema = {
		recipient_email: recipient.email,
		recipient_email_confirm: recipient.email,
		previous_owner_role: 'stay_staff',
		password: org.owner.password,
		acknowledge: true
	};
	await owner.post(`/api/organization-admin/${org.slug}/ownership-transfer`, start);
	const confirm = await transferLink(
		org.owner.email,
		`Confirm the ownership transfer of ${org.name}`,
		/\/ownership-transfer\/confirm/
	);
	await owner.post('/api/ownership-transfers/confirm', { token: confirm.token });
	return transferLink(
		recipient.email,
		`You are offered the ownership of ${org.name}`,
		/\/ownership-transfer\/offer/
	);
}

test.describe('ownership transfer link forms with scripts off @p1', () => {
	test.beforeEach(async () => {
		test.skip(
			!(await featureEnabled('ownership_transfer')),
			'ownership_transfer flag off in the test backend (FEATURE_ORGANIZATION_TRANSFER)'
		);
	});

	const refused = 'This link is not valid any more.';

	for (const { action, submit } of [
		{ action: 'confirm', submit: 'Confirm the transfer' },
		{ action: 'cancel', submit: 'Cancel the transfer' }
	]) {
		test(`${action}: a refused token shows the action error`, async ({ browser }) => {
			const token = junkToken(`transfer-${action}`);
			await submitWithoutScripts(browser, {
				path: `/ownership-transfer/${action}?token=${token}`,
				token,
				submit,
				result: async (page) => {
					await expect(page.getByRole('alert').filter({ hasText: refused })).toBeVisible();
				}
			});
		});
	}

	test('offer: the recipient acknowledges and accepts', async ({ browser }) => {
		test.setTimeout(180_000);
		const org = await createOrganization();
		// The recipient must not own an organization, so never a seeded persona.
		const recipient = await createVerifiedUser('NoScriptRecipient', {
			email: uniqueEmail('transfer-recipient')
		});
		const owner = await ApiClient.login(org.owner.email, org.owner.password);
		try {
			const offer = await arrangeOffer(owner, org, recipient);
			await submitWithoutScripts(browser, {
				...offer,
				who: recipient,
				submit: 'Accept the offer',
				fill: async (page) => {
					await page
						.getByRole('checkbox', {
							name: 'I read what stays with the organization and I understand it.'
						})
						.check();
				},
				result: async (page) => {
					await expect(page.getByRole('heading', { name: 'You accepted the offer' })).toBeVisible();
				}
			});
		} finally {
			// Best effort: never leave an open transfer behind.
			await owner
				.delete(`/api/organization-admin/${org.slug}/ownership-transfer`)
				.catch(() => undefined);
		}
	});
});
