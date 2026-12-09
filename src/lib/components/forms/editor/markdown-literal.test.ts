// src/lib/components/forms/editor/markdown-literal.test.ts
import { describe, it, expect, vi, afterEach } from 'vitest';
import { Editor } from '@tiptap/core';
import { MarkdownManager } from '@tiptap/markdown';
import type { Marked, Tokens } from 'marked';
import {
	createEditorMarked,
	disableLiteralLoad,
	escapeLiteralText,
	installLiteralTextEncoder,
	protectFromEntityDecode
} from './markdown-literal';
import { createEditorExtensions } from './tiptap-config';

const tiptapEscape = (t: string): string => t.replace(/([\\`*_[\]~])/g, '\\$1');

describe('escapeLiteralText', () => {
	it('keeps &, > and a < that cannot open HTML', () => {
		expect(escapeLiteralText('R&D <3 a < b a > b &amp;', tiptapEscape)).toBe(
			'R&D <3 a < b a > b &amp;'
		);
	});

	it('writes &lt; for a < that could open a tag, comment, PI or autolink', () => {
		expect(escapeLiteralText('<b> </b> <!-- --> <?x> <https://x>', tiptapEscape)).toBe(
			'&lt;b> &lt;/b> &lt;!-- --> &lt;?x> &lt;https://x>'
		);
	});

	it('escapes > only at the start of a line', () => {
		expect(escapeLiteralText('> a > b\n  > c', tiptapEscape)).toBe('\\> a > b\n  \\> c');
	});

	it('protects a text that is exactly &nbsp; (Tiptap reads it as an empty paragraph)', () => {
		expect(escapeLiteralText('&nbsp;', tiptapEscape)).toBe('\\&nbsp;');
		expect(escapeLiteralText('a&nbsp;b', tiptapEscape)).toBe('a&nbsp;b');
	});

	it('still applies the Markdown syntax escaper', () => {
		expect(escapeLiteralText('*a* [b]', tiptapEscape)).toBe('\\*a\\* \\[b\\]');
	});
});

describe('protectFromEntityDecode', () => {
	it('escapes every & except the &lt; + tag-start form', () => {
		expect(protectFromEntityDecode('R&D &amp; &#38; &lt;3 &lt;b &lt;/i &lt;!--')).toBe(
			'R&amp;D &amp;amp; &amp;#38; &amp;lt;3 &lt;b &lt;/i &lt;!--'
		);
	});

	it('looks past the end of the text for a split &lt; + tag-start', () => {
		expect(protectFromEntityDecode('a &lt;', '!-- x')).toBe('a &lt;');
		expect(protectFromEntityDecode('a &lt;', ' 3')).toBe('a &amp;lt;');
		expect(protectFromEntityDecode('a &lt;', '')).toBe('a &amp;lt;');
	});
});

describe('createEditorMarked', () => {
	function firstText(instance: Marked, source: string): string {
		const paragraph = instance.lexer(source)[0] as Tokens.Paragraph;
		return (paragraph.tokens[0] as Tokens.Text).text;
	}

	it('LOAD half protects text tokens until it is switched off', () => {
		const instance = createEditorMarked() as unknown as Marked;
		expect(firstText(instance, 'R&D &amp; x')).toBe('R&amp;D &amp;amp; x');
		disableLiteralLoad(instance);
		// Off: marked's own token text, which Tiptap decodes as before (#1421 fallback).
		expect(firstText(instance, 'R&D &amp; x')).toBe('R&D &amp; x');
	});
});

describe('installLiteralTextEncoder', () => {
	afterEach(() => {
		vi.unstubAllEnvs();
		vi.restoreAllMocks();
	});

	it('throws in test when the Tiptap manager no longer has the hooked members', () => {
		expect(() => installLiteralTextEncoder({})).toThrow(/markdown-literal/);
		expect(() => installLiteralTextEncoder(null)).toThrow(/markdown-literal/);
		expect(() =>
			installLiteralTextEncoder({ escapeMarkdownSyntax: () => '', codeTypes: new Set() })
		).toThrow(/encodeTextForMarkdown/);
	});

	it('in production logs and reports failure, so the caller turns the LOAD half off', () => {
		vi.stubEnv('DEV', false);
		vi.stubEnv('MODE', 'production');
		const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
		expect(installLiteralTextEncoder({})).toBe(false);
		expect(error).toHaveBeenCalledWith(expect.stringMatching(/markdown-literal/));
	});

	it('the installed Tiptap version still has the hooked members', () => {
		// Pins the private API this module depends on: fails on a Tiptap upgrade that renames it.
		const manager = new MarkdownManager({ extensions: [] }) as unknown as Record<string, unknown>;
		expect(typeof manager.encodeTextForMarkdown).toBe('function');
		expect(typeof manager.escapeMarkdownSyntax).toBe('function');
		expect(manager.codeTypes).toBeInstanceOf(Set);
		expect(installLiteralTextEncoder(manager)).toBe(true);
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
