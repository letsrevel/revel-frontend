import { test, expect } from '../../support/fixtures';
import { expectNoAxeViolations } from '../../support/checkboxes';
import { fetchWithRetry } from '../../support/api';
import {
	buyerTickets,
	buyViaApi,
	cancelEvent,
	cancelTicket,
	createBuyer,
	createDayMemberWorld,
	deletePass,
	doorTicket,
	newPerson,
	PassPage,
	passCode,
	pdfText,
	personInbox,
	readPass,
	refusal,
	shotEmail,
	ticketOf,
	walletPassJson
} from '../../support/day-members';
import { readAttachment, waitForEmail } from '../../support/mailpit';
import { gotoHydrated } from '../../support/navigation';
import { shot } from '../../support/screenshots';

// J35 (#1611): the ticket files of the person, and the email when the ticket or
// the event is cancelled. The PDF is read with `uv` in E2E_BACKEND_DIR.

test.use({ screenshot: 'only-on-failure', trace: 'retain-on-failure' });

test.describe('J35 ticket files and cancellation @p1', () => {
	test('(c) the email and the page have the files, and they do not name the buyer', async ({
		page
	}, testInfo) => {
		test.setTimeout(180_000);
		const world = await createDayMemberWorld();
		const buyer = await createBuyer();
		const mira = newPerson('Mira Example');
		await buyViaApi(buyer, world, [mira]);
		const { message, path } = await personInbox(mira);
		const pass = await readPass(path);

		const names = (message.Attachments ?? []).map((file) => file.FileName);
		expect(names).toContain('ticket.pdf');
		const pdf = await readAttachment(message, 'ticket.pdf');
		const text = await pdfText(pdf, testInfo.outputPath('ticket.pdf'));
		// The positive control: the text of the PDF can be read.
		expect(text).toContain(mira.fullName);
		const files = [text];
		// Without Apple certificates there is no pass, in the email and on the page alike.
		expect(names.includes('ticket.pkpass')).toBe(!!pass?.apple_wallet_url);
		if (names.includes('ticket.pkpass')) {
			const wallet = await readAttachment(message, 'ticket.pkpass');
			const json = await walletPassJson(wallet, testInfo.outputPath('ticket.pkpass'));
			expect(json, 'the pass has the code of the person').toContain(pass?.code ?? 'no code');
			files.push(json);
		}
		for (const content of files) {
			for (const value of [buyer.firstName, buyer.lastName, buyer.email]) {
				expect(content).not.toContain(value);
			}
		}

		const view = new PassPage(page);
		await gotoHydrated(page, path);
		// The token of each answer has its own time and signature, so only the part before them is equal.
		const href = (await view.file('Download PDF').getAttribute('href')) ?? '';
		expect(href.split(':').slice(0, -2)).toEqual(
			(pass?.pdf_url ?? 'no url').split(':').slice(0, -2)
		);
		expect((await fetchWithRetry(href)).status).toBe(200);
		await expect(view.file('Add to Apple Wallet')).toHaveCount(pass?.apple_wallet_url ? 1 : 0);
		await expect(view.file('Add to Google Wallet')).toHaveCount(pass?.google_wallet_url ? 1 : 0);
		await expectNoAxeViolations(view.main, 'the page with the files');
		await shot(page, testInfo, '40-person-page-files');

		const urls = [pass?.pdf_url, pass?.apple_wallet_url].filter((url) => !!url) as string[];
		for (const url of urls) expect((await fetchWithRetry(url)).status).toBe(200);
		await deletePass(path);
		for (const url of urls) expect((await fetchWithRetry(url)).status).toBe(404);
	});

	for (const [what, cancel, number] of [
		['ticket', cancelTicket, 41],
		['event', cancelEvent, 43]
	] as const) {
		test(`a cancelled ${what}: the person gets an email, and the code is refused`, async ({
			page
		}, testInfo) => {
			test.setTimeout(180_000);
			const world = await createDayMemberWorld();
			const buyer = await createBuyer();
			const mira = newPerson('Mira Example');
			await buyViaApi(buyer, world, [mira]);
			const { message: first, path } = await personInbox(mira);
			const code = await passCode(path);
			// The positive control: the door knows the code before.
			expect((await doorTicket(world, code)).day_member).toBeTruthy();

			await cancel(world, (await ticketOf(buyer, world, mira)).id);

			const message = await waitForEmail({ to: mira.email, excludeIds: [first.ID] });
			expect(message.Subject).toBe(`Your ticket for ${world.event.name} is cancelled`);
			expect(message.Attachments ?? []).toHaveLength(0);
			await shotEmail(page, testInfo, `${number}-email-${what}-cancelled`, message);

			expect((await refusal(doorTicket(world, code))).status).toBe(404);
			await expect
				.poll(() => readPass(path))
				.toMatchObject({ state: 'cancelled', full_name: null, email: null, code: null });
			if (what === 'event') {
				// The buyer's ticket stays active; its person is cancelled, not deleted.
				const day_member = { state: 'cancelled', full_name: null, email: null };
				expect(await buyerTickets(buyer, world)).toMatchObject([{ status: 'active', day_member }]);
			}
			const view = new PassPage(page);
			await gotoHydrated(page, path);
			await expect(view.heading('This ticket is cancelled')).toBeVisible();
			await expect(view.main).not.toContainText(mira.email);
			await expectNoAxeViolations(view.main, `the page of a cancelled ${what}`);
			await shot(page, testInfo, `${number + 1}-person-page-${what}-cancelled`);
		});
	}
});
