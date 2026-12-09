import type { Page } from '@playwright/test';
import { test, expect } from '../../support/fixtures';
import { gotoHydrated, waitForClientAuth } from '../../support/navigation';

// Reflow guard (WCAG 1.4.10) for the site header (#1331). At 320px the signed-in
// header row (wordmark, theme toggle, bell, menu button, language switcher) was
// 340px wide, so every page scrolled sideways by 20px. Fixed with smaller side
// padding, wordmark and gaps below 380px. The assertion is the page itself not
// scrolling horizontally. Only the signed-in test fails without the fix; the
// signed-out row has no bell and already fits, so that test is a regression guard.

const NARROW = { width: 320, height: 900 };

/** Horizontal overflow of the document, in CSS px (0 = the page reflows). */
async function horizontalOverflow(page: Page): Promise<number> {
	return page.evaluate(
		() => document.documentElement.scrollWidth - document.documentElement.clientWidth
	);
}

test.describe('Header reflows at 320px @p2', () => {
	test('signed-in header does not widen the page', async ({ asUser }) => {
		await asUser.setViewportSize(NARROW);
		await gotoHydrated(asUser, '/events');
		await waitForClientAuth(asUser);
		await expect(asUser.getByRole('button', { name: /notifications/i })).toBeVisible();
		await expect.poll(() => horizontalOverflow(asUser)).toBe(0);
	});

	test('signed-out header does not widen the page', async ({ page }) => {
		await page.setViewportSize(NARROW);
		await gotoHydrated(page, '/events');
		await expect.poll(() => horizontalOverflow(page)).toBe(0);
	});
});
