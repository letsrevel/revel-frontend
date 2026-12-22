import { test, expect, type Locator, type Page } from '@playwright/test';

// Regression guard for #1558: when a script chunk failed on the first page load,
// SvelteKit replaced the server-rendered page with the `noindex` error page.
//
// The fix (src/hooks.client.ts) relies on the internal order of SvelteKit's
// hydration code and on Vite's preload helper, so run this spec on every SvelteKit or
// Vite upgrade. CI does not run it.
// It needs the production build: the dev server has no hashed node chunks.

const PAGE = '/es/club-membership-management';
const HEADING = 'Gestiona un club, no una hoja de cálculo';
const MISSING_PAGE = '/this-page-does-not-exist';
const NEXT_PAGE = '/es/eventbrite-alternative';
const SIGNED_IN_PAGE = '/dashboard/tickets';
const FORM_PAGE = '/login';
// ssr = false: the server sends only the start script.
const CLIENT_ONLY_PAGE = '/events/confirm-action?token=x';

/** The node ids the server tells the client to hydrate: root layout first, page last. */
async function nodeIds(page: Page, path: string): Promise<string[]> {
	const html = await (await page.request.get(path)).text();
	const ids = html.match(/node_ids: \[([\d, ]+)\]/)?.[1];
	if (!ids) throw new Error(`No node_ids in the document of ${path}`);
	return ids.split(', ');
}

/** Aborts the script of one node. Returns the number of aborted requests so far. */
async function abortNode(page: Page, id: string): Promise<() => number> {
	let aborted = 0;
	await page.route(new RegExp(`/immutable/nodes/${id}\\.[^/]+\\.js$`), (route) => {
		aborted++;
		return route.abort();
	});
	return () => aborted;
}

/**
 * Waits until the client hook logs the error object of the failed import: this
 * proves that hydration ran and reached the failure. Returns the number of
 * `__data.json` requests: SvelteKit sends one directly after that log when it
 * starts to build the error page, so 0 means that it stopped. That does not
 * depend on how fast the error page renders.
 */
async function gotoAndFail(page: Page, path: string, aborted: () => number): Promise<number> {
	let dataRequests = 0;
	page.on('request', (request) => {
		if (request.url().includes('/__data.json')) dataRequests++;
	});
	const logged = page.waitForEvent('console', {
		predicate: async (message) =>
			message.type() === 'error' &&
			message.args().length === 1 &&
			(await message.args()[0].evaluate((value: unknown) => value instanceof TypeError))
	});
	await page.goto(path);
	await logged;
	expect(aborted()).toBeGreaterThan(0);
	await page.waitForTimeout(1_500);
	return dataRequests;
}

const noindex = (page: Page): Locator => page.locator('meta[name="robots"][content*="noindex"]');
const heading = (page: Page): Locator => page.getByRole('heading', { level: 1 });

test.describe('failed script chunk (#1558)', () => {
	for (const [name, index] of [
		['root layout', 0],
		['group layout', 1],
		['page', 2]
	] as const) {
		test(`keeps the server-rendered page when the ${name} chunk fails`, async ({ page }) => {
			let documents = 0;
			page.on('request', (request) => {
				if (request.isNavigationRequest() && request.frame() === page.mainFrame()) documents++;
			});
			const ids = await nodeIds(page, PAGE);
			expect(ids).toHaveLength(3);
			const aborted = await abortNode(page, ids[index]);

			expect(await gotoAndFail(page, PAGE, aborted), 'no error page started').toBe(0);

			await expect(heading(page)).toHaveText(HEADING);
			await expect(noindex(page)).toHaveCount(0);
			expect(documents, 'no reload').toBe(1);
			// The page is kept because hydration stopped, not because it succeeded.
			await expect(page.locator('body')).not.toHaveAttribute('data-hydrated');
		});
	}

	test('a server 404 keeps its error page and noindex', async ({ page }) => {
		const response = await page.goto(MISSING_PAGE);
		expect(response?.status()).toBe(404);
		await expect(page.locator('body')).toHaveAttribute('data-hydrated', 'true');
		await expect(noindex(page)).toHaveCount(1);
	});

	test('a server 404 keeps noindex when its own chunk fails', async ({ page }) => {
		const ids = await nodeIds(page, MISSING_PAGE);
		const aborted = await abortNode(page, ids[ids.length - 1]);
		expect(await gotoAndFail(page, MISSING_PAGE, aborted), 'no error page started').toBe(0);
		await expect(noindex(page)).toHaveCount(1);
		await expect(heading(page)).toBeVisible();
	});

	test('a page with a POST form shows the error page', async ({ page }) => {
		const ids = await nodeIds(page, FORM_PAGE);
		const aborted = await abortNode(page, ids[ids.length - 1]);
		// Proves that the count of 0 in the tests above can fail.
		expect(await gotoAndFail(page, FORM_PAGE, aborted)).toBeGreaterThan(0);
		// Not a count of noindex tags: this page can send its own.
		await expect(page.getByText('500', { exact: true })).toBeVisible();
		await expect(page.locator('form')).toHaveCount(0);
	});

	// The pages with a form without a method (polls, questionnaires) need a backend,
	// and no page has a GET form, so put the form in the HTML of a landing page.
	for (const [form, kept] of [
		['<form>', false],
		['<form method="get">', true]
	] as const) {
		test(`a page with ${form} ${kept ? 'is kept' : 'shows the error page'}`, async ({ page }) => {
			const ids = await nodeIds(page, PAGE);
			const aborted = await abortNode(page, ids[ids.length - 1]);
			await page.route(`**${PAGE}`, async (route) => {
				const response = await route.fetch();
				const html = await response.text();
				const body = html.replace(/<main[^>]*>/, (main) => `${main}${form}<input></form>`);
				await route.fulfill({ response, body });
			});

			const dataRequests = await gotoAndFail(page, PAGE, aborted);

			await expect(page.locator('main form')).toHaveCount(kept ? 1 : 0);
			await expect(noindex(page)).toHaveCount(kept ? 0 : 1);
			expect(dataRequests > 0).toBe(!kept);
		});
	}

	test('client-side navigation to a page with a failed chunk shows the error page', async ({
		page
	}) => {
		const ids = await nodeIds(page, NEXT_PAGE);
		const aborted = await abortNode(page, ids[ids.length - 1]);
		await page.goto(PAGE);
		await expect(page.locator('body')).toHaveAttribute('data-hydrated', 'true');

		// With the keyboard: on WebKit, Playwright's pointer click on this link times out.
		await page.locator(`a[href="${NEXT_PAGE}"]`).first().press('Enter');

		await expect(noindex(page)).toHaveCount(1);
		expect(aborted()).toBeGreaterThan(0);
	});

	test('a signed-in page shows the error page, not an endless spinner', async ({
		page,
		baseURL
	}) => {
		// The frontend server only decodes this cookie (the backend verifies it), so
		// a placeholder without a signature opens the page and no backend is needed.
		const claims = { user_id: 'e2e', exp: Math.floor(Date.now() / 1000) + 3600 };
		const payload = Buffer.from(JSON.stringify(claims)).toString('base64url');
		await page
			.context()
			.addCookies([{ name: 'access_token', value: `e2e.${payload}.unsigned`, url: baseURL }]);
		const ids = await nodeIds(page, SIGNED_IN_PAGE);
		const aborted = await abortNode(page, ids[ids.length - 1]);

		await gotoAndFail(page, SIGNED_IN_PAGE, aborted);

		await expect(noindex(page)).toHaveCount(1);
		await expect(heading(page)).toBeVisible();
	});

	test('a client-only page shows the error page, not a blank page', async ({ page }) => {
		// The shell of an `ssr = false` page has no node_ids, so abort every node
		// above the root layout (0) and the root error page (1).
		const aborted = await abortNode(page, '(?:[2-9]|\\d{2,})');
		await page.goto(CLIENT_ONLY_PAGE);
		await expect(noindex(page)).toHaveCount(1);
		await expect(heading(page)).toBeVisible();
		expect(aborted()).toBeGreaterThan(0);
	});
});
