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

			// Inside a question card: label, helper text and toolbar flow one under
			// the other (no overlap), and an option's text input keeps most of the card.
			const card = section
				.getByRole('textbox', { name: 'Question Text (Markdown)' })
				.first()
				.locator('xpath=ancestor::div[contains(@class,"rounded-lg")][1]');
			const boxes = await card
				.locator('label, [role="toolbar"], .markdown-editor-surface, p.text-muted-foreground')
				.evaluateAll((els) =>
					els
						.filter((el) => (el as HTMLElement).offsetParent !== null)
						.map((el) => {
							const r = el.getBoundingClientRect();
							return {
								name: el.className || el.tagName,
								top: r.top,
								bottom: r.bottom,
								left: r.left,
								right: r.right
							};
						})
				);
			for (let i = 0; i < boxes.length; i++) {
				for (let j = i + 1; j < boxes.length; j++) {
					const [a, b] = [boxes[i], boxes[j]];
					const v = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
					const h = Math.min(a.right, b.right) - Math.max(a.left, b.left);
					expect(v > 1 && h > 1, `${a.name} overlaps ${b.name}`).toBe(false);
				}
			}

			// The empty question editor shows its whole placeholder: it wraps instead of
			// being clipped, and the paragraph and editor surface grow to contain it.
			const placeholder = await section
				.getByRole('textbox', { name: 'Question Text (Markdown)' })
				.first()
				.locator('p[data-placeholder]')
				.first()
				.evaluate((el) => {
					const before = getComputedStyle(el, '::before');
					const box = el.getBoundingClientRect();
					const surface = el.closest('.markdown-editor-surface')?.getBoundingClientRect();
					return {
						content: before.content,
						width: parseFloat(before.width),
						height: parseFloat(before.height),
						overflow: before.overflow,
						textOverflow: before.textOverflow,
						box: { top: box.top, bottom: box.bottom, width: box.width },
						surface: surface ? { top: surface.top, bottom: surface.bottom } : null
					};
				});
			expect(placeholder.content).not.toBe('none');
			expect(placeholder.content.length).toBeGreaterThan(2);
			expect(placeholder.height).toBeGreaterThan(0);
			expect(placeholder.textOverflow).not.toBe('ellipsis');
			expect(placeholder.width).toBeLessThanOrEqual(placeholder.box.width + 1);
			// Fully inside its paragraph, and the paragraph inside the editor surface.
			expect(placeholder.height).toBeLessThanOrEqual(
				placeholder.box.bottom - placeholder.box.top + 1
			);
			expect(placeholder.surface).not.toBeNull();
			if (placeholder.surface) {
				expect(placeholder.box.top).toBeGreaterThanOrEqual(placeholder.surface.top - 1);
				expect(placeholder.box.bottom).toBeLessThanOrEqual(placeholder.surface.bottom + 1);
			}

			const optionInput = section.getByPlaceholder('Option 1').first();
			const mcCard = optionInput.locator('xpath=ancestor::div[contains(@class,"rounded-lg")][1]');
			const [inputBox, cardBox] = [await optionInput.boundingBox(), await mcCard.boundingBox()];
			expect(inputBox).not.toBeNull();
			expect(cardBox).not.toBeNull();
			if (inputBox && cardBox) {
				expect(inputBox.width).toBeGreaterThanOrEqual(cardBox.width * 0.6);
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
