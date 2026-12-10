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
	isNbspOnlyParagraph,
	loneOpenerLinkText,
	protectFromEntityDecode,
	savedTagRunText
} from './markdown-literal';
import { createEditorExtensions } from './tiptap-config';

const tiptapEscape = (t: string): string => t.replace(/([\\`*_[\]~])/g, '\\$1');

describe('escapeLiteralText', () => {
	it('keeps &, > and a < that cannot open HTML', () => {
		expect(escapeLiteralText('R&D <3 a < b a > b &amp;', tiptapEscape)).toBe(
			'R&D <3 a < b a > b &amp;'
		);
	});

	it('writes &lt;...&gt; for a tag-shaped run (tag, comment, PI, autolink)', () => {
		expect(escapeLiteralText('<b> </b> <!-- --> <?x> <https://x>', tiptapEscape)).toBe(
			'&lt;b&gt; &lt;/b&gt; &lt;!-- --&gt; &lt;?x&gt; &lt;https://x&gt;'
		);
	});

	it('writes &lt; for a lone < that could open HTML, and keeps a > outside a run', () => {
		expect(escapeLiteralText('<b and more', tiptapEscape)).toBe('&lt;b and more');
		expect(escapeLiteralText('a > b <3', tiptapEscape)).toBe('a > b <3');
	});

	it('escapes > only at the start of a line', () => {
		expect(escapeLiteralText('> a > b\n  > c', tiptapEscape)).toBe('\\> a > b\n  \\> c');
	});

	it('protects a paragraph that is only &nbsp; and whitespace (Tiptap reads it as empty)', () => {
		for (const [text, saved] of [
			['&nbsp;', '\\&nbsp;'],
			[' &nbsp;', ' \\&nbsp;'],
			['&nbsp; ', '\\&nbsp; '],
			['&nbsp;&nbsp;', '\\&nbsp;\\&nbsp;']
		]) {
			expect(escapeLiteralText(text, tiptapEscape, true)).toBe(saved);
		}
		expect(escapeLiteralText('a&nbsp;b', tiptapEscape, true)).toBe('a&nbsp;b');
		// Next to other nodes (e.g. bold text) the paragraph is not empty: no escape.
		expect(escapeLiteralText('&nbsp;', tiptapEscape, false)).toBe('&nbsp;');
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

describe('isNbspOnlyParagraph', () => {
	it('is true only for &nbsp;, whitespace and hard breaks with at least one &nbsp;', () => {
		const t = (text: string) => ({ type: 'text', text });
		const br = { type: 'hardBreak' };
		expect(isNbspOnlyParagraph({ content: [t('&nbsp;')] })).toBe(true);
		expect(isNbspOnlyParagraph({ content: [t('&nbsp;'), br, t(' &nbsp; ')] })).toBe(true);
		expect(isNbspOnlyParagraph({ content: [t(' '), br] })).toBe(false);
		expect(isNbspOnlyParagraph({ content: [t('&nbsp;'), t('x')] })).toBe(false);
		expect(isNbspOnlyParagraph({ content: [t('&nbsp;'), { type: 'image' }] })).toBe(false);
		expect(isNbspOnlyParagraph(undefined)).toBe(false);
		// A marked child (bold &nbsp;) keeps the paragraph non-empty: no escape (#1425).
		expect(isNbspOnlyParagraph({ content: [{ ...t('&nbsp;'), marks: [{ type: 'bold' }] }] })).toBe(
			false
		);
	});
});

describe('savedTagRunText', () => {
	it('reads a saved tag run and undoes Tiptap escapes inside it', () => {
		// Tiptap decodes the returned text: an &amp; that SAVE wrote becomes & again.
		expect(savedTagRunText('&lt;a\\_b x=1&amp;2&gt; rest')).toEqual({
			raw: '&lt;a\\_b x=1&amp;2&gt;',
			text: '&lt;a_b x=1&amp;2&gt;'
		});
		expect(savedTagRunText('&lt;3 &gt;')).toBeUndefined();
		expect(savedTagRunText('x &lt;b&gt;')).toBeUndefined();
		// Unescaped Markdown between a legacy &lt; and &gt; is not a run.
		expect(savedTagRunText('&lt;b then **x** c&gt;')).toBeUndefined();
		expect(savedTagRunText('&lt;y [a](b) z&gt;')).toBeUndefined();
		expect(savedTagRunText('&lt;a\\*b&gt;')?.text).toBe('&lt;a*b&gt;');
	});

	it('SAVE entity-encodes a run body, so LOAD can stop a scan at the next &lt;', () => {
		// SAVE: an & that Tiptap would decode becomes &amp;, so no saved body holds &lt; or &gt;.
		expect(escapeLiteralText('<a &lt; b &gt; c & d &copy; &#38;>', tiptapEscape)).toBe(
			'&lt;a &amp;lt; b &amp;gt; c & d &copy; &amp;#38;&gt;'
		);
		expect(savedTagRunText('&lt;a &amp;lt; b &amp;gt; c & d&gt;')?.raw).toBe(
			'&lt;a &amp;lt; b &amp;gt; c & d&gt;'
		);
		// LOAD: an opener without a closer stops at the next opener.
		expect(savedTagRunText('&lt;a &lt;b&gt;')).toBeUndefined();
		expect(savedTagRunText('&lt;b&gt;')?.raw).toBe('&lt;b&gt;');
		// Long runs stay runs (no length cap).
		const url = `https://example.com/${'a_b'.repeat(200)}`;
		const saved = escapeLiteralText(`<${url}>`, tiptapEscape);
		expect(saved.endsWith('&gt;')).toBe(true);
		expect(savedTagRunText(saved)?.text).toBe(`&lt;${url}&gt;`);
	});
});

describe('savedTagRunText with raw Markdown characters (#1425)', () => {
	it('accepts raw _ * ~ and backslash unless the body is real Markdown', () => {
		expect(savedTagRunText('&lt;my_tag&gt;')?.text).toBe('&lt;my_tag&gt;');
		expect(savedTagRunText('&lt;a*b&gt;')?.text).toBe('&lt;a*b&gt;');
		expect(savedTagRunText('&lt;e~f&gt;')?.text).toBe('&lt;e~f&gt;');
		expect(savedTagRunText('&lt;first_last@x.com&gt;')?.text).toBe('&lt;first_last@x.com&gt;');
		expect(savedTagRunText('&lt;a *x* b&gt;')).toBeUndefined();
		expect(savedTagRunText('&lt;a _x_ b&gt;')).toBeUndefined();
		expect(savedTagRunText('&lt;a `x` b&gt;')).toBeUndefined();
		expect(savedTagRunText('&lt;a ~~x~~ b&gt;')).toBeUndefined();
	});

	// A backtracking blow-up takes seconds: the budget (about 20x the usual time) fails it,
	// and the timeout fails a hang.
	it('stays fast on a long line of openers with and without closers', { timeout: 5000 }, () => {
		const started = performance.now();
		savedTagRunText(`&lt;a${'\\_'.repeat(20000)}`);
		savedTagRunText(`&lt;a${'*a_'.repeat(20000)}&lt;b&gt;`);
		for (const chunk of '&lt;a_b '.repeat(5000).split(' ')) savedTagRunText(chunk);
		expect(performance.now() - started).toBeLessThan(1500);
	});
});

describe('loneOpenerLinkText (#1424)', () => {
	it('takes a lone &lt; and the URL or email after it, up to the next space', () => {
		expect(loneOpenerLinkText('&lt;https://x.com rest')).toEqual({
			raw: '&lt;https://x.com',
			text: '&lt;https://x.com'
		});
		expect(loneOpenerLinkText('&lt;www.x.com/a\\_b&c')?.text).toBe('&lt;www.x.com/a_b&amp;c');
		expect(loneOpenerLinkText('&lt;first\\_last@x.com')?.text).toBe('&lt;first_last@x.com');
	});

	it('ignores anything marked would not link, and a second &lt; ends the word', () => {
		expect(loneOpenerLinkText('&lt;b and more')).toBeUndefined();
		expect(loneOpenerLinkText('&lt;3 https://x.com')).toBeUndefined();
		expect(loneOpenerLinkText('&lt;nothing@here')).toBeUndefined();
		expect(loneOpenerLinkText('&lt;https://x.com&lt;b')?.raw).toBe('&lt;https://x.com');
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
