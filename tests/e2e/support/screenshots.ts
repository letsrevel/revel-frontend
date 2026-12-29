/**
 * Step screenshots for review by a person. Off unless E2E_SCREENSHOT_DIR is set.
 * Failure screenshots and traces are Playwright's own (`test-results/`).
 */
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import type { Locator, Page, TestInfo } from '@playwright/test';

/**
 * Save `<name>.desktop.png` or `<name>.mobile.png` (full page). A retry adds
 * `.retry<n>`, so that it does not overwrite the first try. With `scrollArea`
 * (the inner scroll container of a dialog) a second `<name>-b` shows its end.
 */
export async function shot(
	page: Page,
	testInfo: TestInfo,
	name: string,
	scrollArea?: Locator
): Promise<void> {
	const dir = process.env.E2E_SCREENSHOT_DIR;
	if (!dir) return;
	const size = testInfo.project.name.startsWith('mobile') ? 'mobile' : 'desktop';
	const retry = testInfo.retry > 0 ? `.retry${testInfo.retry}` : '';
	const file = (base: string) => join(dir, `${base}.${size}${retry}.png`);

	try {
		mkdirSync(dir, { recursive: true });
		await page.screenshot({ path: file(name), fullPage: true, animations: 'disabled' });
		if (!scrollArea) return;
		const before = await scrollArea.evaluate((element) => {
			const top = element.scrollTop;
			element.scrollTop = element.scrollHeight;
			return top;
		});
		try {
			await page.screenshot({ path: file(`${name}-b`), fullPage: true, animations: 'disabled' });
		} finally {
			await scrollArea.evaluate((element, top) => {
				element.scrollTop = top;
			}, before);
		}
	} catch (error) {
		// A missing picture must not fail a journey; a closed page is a real failure.
		if (page.isClosed()) throw error;
		console.warn(`Screenshot ${name} failed: ${String(error)}`);
	}
}
