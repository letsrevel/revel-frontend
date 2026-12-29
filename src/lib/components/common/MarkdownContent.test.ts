import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/svelte';
import MarkdownContent from './MarkdownContent.svelte';

describe('MarkdownContent', () => {
	it('demotes markdown headings one level so pages keep a single h1', () => {
		const { container } = render(MarkdownContent, {
			props: { content: '# Top\n\n## Section\n\ntext' }
		});

		expect(container.querySelector('h1')).toBeNull();
		expect(container.querySelector('h2')?.textContent).toBe('Top');
		expect(container.querySelector('h3')?.textContent).toBe('Section');
	});

	it('caps demotion at h6', () => {
		const { container } = render(MarkdownContent, {
			props: { content: '###### Deep' }
		});

		expect(container.querySelector('h6')?.textContent).toBe('Deep');
	});

	it('still renders plain markdown content', () => {
		const { container } = render(MarkdownContent, {
			props: { content: 'Hello **world**' }
		});

		expect(container.querySelector('strong')?.textContent).toBe('world');
	});

	it('is keyboard focusable when it is a named scroll region', () => {
		const { getByRole } = render(MarkdownContent, {
			props: { content: 'text', ariaLabel: 'Description' }
		});

		expect(getByRole('region', { name: 'Description' })).toHaveAttribute('tabindex', '0');
	});

	it('is a named, focusable region even without an ariaLabel', () => {
		const { getByRole } = render(MarkdownContent, { props: { content: 'text' } });

		const region = getByRole('region', { name: 'Formatted text' });
		expect(region).toHaveAttribute('tabindex', '0');
	});

	it('keeps inline text out of a named region, so a wrapping label keeps its text', () => {
		const { container } = render(MarkdownContent, {
			props: { content: 'Actual **question**', inline: true }
		});
		const box = container.querySelector('.markdown-content');
		expect(box).not.toHaveAttribute('role');
		expect(box).not.toHaveAttribute('aria-label');
		expect(box).not.toHaveAttribute('tabindex');

		// The poll and questionnaire forms put inline markdown inside <label for>.
		const label = document.createElement('label');
		label.htmlFor = 'q1';
		label.append(box as Element);
		const input = document.createElement('textarea');
		input.id = 'q1';
		container.append(label, input);
		expect(screen.getByRole('textbox', { name: 'Actual question' })).toBe(input);
	});
});

describe('MarkdownContent linksInNewTab', () => {
	it('opens links in a new tab only when asked', () => {
		const content = '[a](/a)';
		const on = render(MarkdownContent, { props: { content, linksInNewTab: true } });
		expect(on.container.querySelector('a')).toHaveAttribute('target', '_blank');
		const off = render(MarkdownContent, { props: { content } });
		expect(off.container.querySelector('a')).not.toHaveAttribute('target');
	});
});
