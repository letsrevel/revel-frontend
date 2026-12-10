import { render, screen, fireEvent } from '@testing-library/svelte';
import { describe, it, expect, vi } from 'vitest';
import SectionEditor from './SectionEditor.svelte';

/** #1448: every control in the section header needs an accessible name on a phone. */
describe('SectionEditor header accessibility', () => {
	function renderSection() {
		return render(SectionEditor, {
			props: {
				section: { id: 's-1', name: 'Intro', questions: [] },
				onUpdate: vi.fn(),
				onRemove: vi.fn(),
				onAddQuestion: vi.fn(),
				onUpdateQuestion: vi.fn(),
				onRemoveQuestion: vi.fn(),
				onMoveQuestionUp: vi.fn(),
				onMoveQuestionDown: vi.fn()
			}
		});
	}

	it('names the section name input', () => {
		renderSection();
		const input = screen.getByDisplayValue('Intro');
		const label = input.getAttribute('aria-label') ?? '';
		expect(label).not.toBe('');
		expect(screen.getByRole('textbox', { name: label })).toBe(input);
	});

	it('exposes the collapse state on the toggle button', async () => {
		renderSection();
		const toggle = screen.getAllByRole('button').find((b) => b.hasAttribute('aria-expanded'));
		if (!toggle) throw new Error('collapse toggle not found');
		expect(toggle.getAttribute('aria-expanded')).toBe('true');
		await fireEvent.click(toggle);
		expect(toggle.getAttribute('aria-expanded')).toBe('false');
	});

	it('lets the add-question buttons wrap instead of overflowing', () => {
		renderSection();
		const add = screen.getAllByRole('button', { name: /multiple choice/i })[0];
		expect(add.parentElement?.className).toContain('flex-wrap');
	});
});
