import { render, screen, waitFor } from '@testing-library/svelte';
import { describe, it, expect, vi } from 'vitest';
import CheckboxListEditor from './CheckboxListEditor.svelte';
import { checkboxRowsFrom } from './checkbox-draft';

// The real MarkdownEditor: a stored text must not be rewritten just by loading it,
// since the server's id is a fingerprint of the text.
describe('CheckboxListEditor with the markdown editor', () => {
	it('does not report a change when it loads stored texts', async () => {
		const onChange = vi.fn();
		render(CheckboxListEditor, {
			props: {
				rows: checkboxRowsFrom([{ text: '* one\n* two  \n\n\n', required: true }]),
				onChange,
				scope: 'event',
				idPrefix: 'e'
			}
		});
		await waitFor(() =>
			expect(document.querySelector('[contenteditable="true"]')).toHaveTextContent('one')
		);
		expect(screen.getByRole('textbox', { name: 'Text of checkbox 1' })).toBeInTheDocument();
		expect(onChange).not.toHaveBeenCalled();
	});
});
