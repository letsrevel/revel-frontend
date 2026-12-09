// src/lib/components/forms/editor/markdown-literal.test.ts
import { describe, it, expect, vi, afterEach } from 'vitest';
import { Editor } from '@tiptap/core';
import { MarkdownManager } from '@tiptap/markdown';
import { escapeLiteralText, installLiteralTextEncoder } from './markdown-literal';
import { createEditorExtensions } from './tiptap-config';

const tiptapEscape = (t: string): string => t.replace(/([\\`*_[\]~])/g, '\\$1');

describe('escapeLiteralText', () => {
	it('keeps & and a < that cannot open HTML', () => {
		expect(escapeLiteralText('R&D <3 a < b', tiptapEscape)).toBe('R&D <3 a < b');
	});

	it('escapes a < that could open a tag, comment, PI or autolink', () => {
		expect(escapeLiteralText('<b> </b> <!-- --> <?x> <https://x>', tiptapEscape)).toBe(
			'\\<b> \\</b> \\<!-- --> \\<?x> \\<https://x>'
		);
	});

	it('escapes > only at the start of a line', () => {
		expect(escapeLiteralText('> a > b\n  > c', tiptapEscape)).toBe('\\> a > b\n  \\> c');
	});

	it('still applies the Markdown syntax escaper', () => {
		expect(escapeLiteralText('*a* [b]', tiptapEscape)).toBe('\\*a\\* \\[b\\]');
	});
});

describe('installLiteralTextEncoder', () => {
	afterEach(() => vi.restoreAllMocks());

	it('throws in test when the Tiptap manager no longer has the hooked members', () => {
		expect(() => installLiteralTextEncoder({})).toThrow(/markdown-literal/);
		expect(() => installLiteralTextEncoder(null)).toThrow(/markdown-literal/);
		expect(() =>
			installLiteralTextEncoder({ escapeMarkdownSyntax: () => '', codeTypes: new Set() })
		).toThrow(/encodeTextForMarkdown/);
	});

	it('the installed Tiptap version still has the hooked members', () => {
		// Pins the private API this module depends on: fails on a Tiptap upgrade that renames it.
		const manager = new MarkdownManager({ extensions: [] }) as unknown as Record<string, unknown>;
		expect(typeof manager.encodeTextForMarkdown).toBe('function');
		expect(typeof manager.escapeMarkdownSyntax).toBe('function');
		expect(manager.codeTypes).toBeInstanceOf(Set);
	});

	it('is what the editor uses to save text', () => {
		const editor = new Editor({
			element: document.createElement('div'),
			extensions: createEditorExtensions()
		});
		const manager = editor.markdown as unknown as { encodeTextForMarkdown: unknown };
		expect(manager.encodeTextForMarkdown).not.toBe(
			MarkdownManager.prototype['encodeTextForMarkdown' as keyof MarkdownManager]
		);
		editor.destroy();
	});
});
