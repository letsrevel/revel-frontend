import { test, expect } from '../../support/fixtures';
import { createOrganization } from '../../support/factories';
import { authenticateContext } from '../../support/session';
import { gotoHydrated, waitForClientAuth } from '../../support/navigation';

// #1448 — the questionnaire builder must be usable on a phone: no horizontal
// overflow, the section's add-question buttons fully on screen, and the layout
// shots saved for review. Builds a section with two questions in the UI (the
// create page shares SectionEditor/QuestionEditor with the edit page).

const WIDTHS = [320, 375, 414] as const;

test.describe('J11 questionnaire builder on mobile @p2', () => {
	for (const width of WIDTHS) {
		test(`no horizontal overflow and add buttons fit at ${width}px`, async ({
			browser
		}, testInfo) => {
			const org = await createOrganization();
			const context = await browser.newContext({
				viewport: { width, height: 800 },
				hasTouch: true,
				isMobile: true
			});
			await authenticateContext(context, org.owner);
			const page = await context.newPage();

			await gotoHydrated(page, `/org/${org.slug}/admin/questionnaires/new`);
			await waitForClientAuth(page);

			await page.getByRole('button', { name: 'Add Section' }).first().click();
			const section = page.locator('div.border-2.border-dashed');
			await section.getByLabel('Section name...').fill('About you');
			await section.getByRole('button', { name: 'Free Text' }).first().click();
			await section.getByRole('button', { name: 'Multiple Choice' }).first().click();
			await expect(section.getByRole('textbox', { name: 'Question Text (Markdown)' })).toHaveCount(
				2
			);

			const overflow = await page.evaluate(() => ({
				scrollWidth: document.documentElement.scrollWidth,
				clientWidth: document.documentElement.clientWidth
			}));
			expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.clientWidth);

			// Every add button in the section is fully inside the viewport.
			for (const name of ['Multiple Choice', 'Free Text', 'File Upload']) {
				for (const button of await section.getByRole('button', { name }).all()) {
					await button.scrollIntoViewIfNeeded();
					const box = await button.boundingBox();
					expect(box, `${name} button has a box`).not.toBeNull();
					if (!box) continue;
					expect(box.x).toBeGreaterThanOrEqual(0);
					expect(box.x + box.width).toBeLessThanOrEqual(width);
				}
			}

			await section.scrollIntoViewIfNeeded();
			await page.screenshot({
				path: testInfo.outputPath(`questionnaire-editor-${width}.png`),
				fullPage: true
			});
			await context.close();
		});
	}
});
