// src/lib/components/forms/editor/tiptap-config.entities.test.ts
// Literal `&` / `<` / `>` round-trip through the REAL Tiptap editor (#1421).
import { describe, it, expect } from 'vitest';
import { Editor, type JSONContent } from '@tiptap/core';
import { Marked, marked } from 'marked';
import { createEditorExtensions } from './tiptap-config';

// Snapshot the global marked defaults before any editor exists in this file.
const globalBreaksBefore = marked.defaults.breaks;
const globalTokenizerBefore = marked.defaults.tokenizer;

function newEditor(): Editor {
	return new Editor({
		element: document.createElement('div'),
		extensions: createEditorExtensions()
	});
}

/** Load stored Markdown, then save it again. Returns the editor text and the saved Markdown. */
function loadAndSave(markdown: string): { text: string; saved: string } {
	const editor = newEditor();
	editor.commands.setContent(markdown, { contentType: 'markdown' });
	const result = { text: editor.getText(), saved: editor.getMarkdown().trimEnd() };
	editor.destroy();
	return result;
}

/** Save a paragraph whose text the user typed. */
function saveTyped(text: string): string {
	const editor = newEditor();
	const doc: JSONContent = {
		type: 'doc',
		content: [{ type: 'paragraph', content: [{ type: 'text', text }] }]
	};
	editor.commands.setContent(doc);
	const saved = editor.getMarkdown().trimEnd();
	editor.destroy();
	return saved;
}

// The page renderer's parser config (MarkdownContent.svelte), WITHOUT the
// sanitizer, so a raw tag would be visible in the output.
const renderer = new Marked({ gfm: true, breaks: true });

describe('typed text saves byte for byte', () => {
	it.each(['R&D', '<3', 'a < b', 'AT&T', '?a=1&b=2', 'Tom & Jerry <3 you', 'a >= b'])(
		'%s',
		(typed) => {
			expect(saveTyped(typed)).toBe(typed);
		}
	);

	it('saves a < that could open HTML as &lt;, never as a backslash escape', () => {
		// The backend sanitizer (nh3) strips `\<laptop>` as a tag but keeps `&lt;laptop&gt;`.
		const saved = saveTyped('Bring your <laptop>');
		expect(saved).toBe('Bring your &lt;laptop&gt;');
		expect(saved).not.toContain('\\<');
		expect(loadAndSave(saved)).toEqual({ text: 'Bring your <laptop>', saved });
	});

	it('saves a line-start > as \\> and loads it back as typed', () => {
		const saved = saveTyped('> not a quote');
		expect(saved).toBe('\\> not a quote');
		expect(loadAndSave(saved)).toEqual({ text: '> not a quote', saved });
	});

	it.each(['&nbsp;', ' &nbsp;', '&nbsp; ', '&nbsp;&nbsp;'])(
		'keeps a paragraph that is only a typed %j',
		(typed) => {
			const saved = saveTyped(typed);
			expect(saved).not.toBe('');
			expect(loadAndSave(saved).text.trim()).toBe(typed.trim());
		}
	);

	it('keeps a paragraph of &nbsp; lines joined by soft breaks', () => {
		const editor = newEditor();
		editor.commands.setContent({
			type: 'doc',
			content: [
				{
					type: 'paragraph',
					content: [
						{ type: 'text', text: '&nbsp;' },
						{ type: 'hardBreak' },
						{ type: 'text', text: '&nbsp;' }
					]
				}
			]
		});
		const saved = editor.getMarkdown().trimEnd();
		editor.destroy();
		expect(saved).not.toBe('');
		expect(loadAndSave(saved)).toEqual({ text: '&nbsp;\n&nbsp;', saved });
	});

	it('does not escape &nbsp; next to other text', () => {
		const editor = newEditor();
		editor.commands.setContent({
			type: 'doc',
			content: [
				{
					type: 'paragraph',
					content: [
						{ type: 'text', text: 'x', marks: [{ type: 'bold' }] },
						{ type: 'text', text: '&nbsp;' }
					]
				}
			]
		});
		expect(editor.getMarkdown().trimEnd()).toBe('**x**&nbsp;');
		editor.destroy();
	});

	it('a long typed <https://...> with underscores keeps its page link and round-trips', () => {
		const url = `https://example.com/${'a_b'.repeat(150)}`;
		const saved = saveTyped(`see <${url}> end`);
		expect(saved.endsWith('&gt; end')).toBe(true);
		expect(loadAndSave(saved)).toEqual({ text: `see <${url}> end`, saved });
		expect(renderer.parse(saved)).not.toContain('%3E');
	});

	it.each([
		['<https://x.com/a&lt;b>', '&lt;https://x.com/a&amp;lt;b&gt;'],
		['<https://x.com/?q=&lt;b>c', '&lt;https://x.com/?q=&amp;lt;b&gt;c'],
		['<a &lt; b>', '&lt;a &amp;lt; b&gt;'],
		['<a &gt; b>', '&lt;a &amp;gt; b&gt;'],
		['<b &lt;i>', '&lt;b &amp;lt;i&gt;'],
		['x <a href="?a=1&lt;2">y', 'x &lt;a href="?a=1&amp;lt;2"&gt;y'],
		['<a href="?a=1&b=2">', '&lt;a href="?a=1&b=2"&gt;'],
		['<a &copy; b>', '&lt;a &copy; b&gt;'],
		['<a &quot;x&quot; &#38;>', '&lt;a &amp;quot;x&amp;quot; &amp;#38;&gt;'],
		['<a &amp; b>', '&lt;a &amp;amp; b&gt;']
	])('a typed tag run %s is saved as &lt;...&gt; and round-trips', (typed, expected) => {
		const saved = saveTyped(typed);
		expect(saved).toBe(expected);
		expect(loadAndSave(saved)).toEqual({ text: typed, saved });
		expect(renderer.parse(saved)).not.toContain('%3E');
	});

	it('a typed <https://x> stays text and keeps the page link without the >', () => {
		const saved = saveTyped('see <https://x.com>');
		expect(saved).toBe('see &lt;https://x.com&gt;');
		expect(loadAndSave(saved)).toEqual({ text: 'see <https://x.com>', saved });
		expect(renderer.parse(saved)).toContain('href="https://x.com"');
	});

	it('saves a typed literal "&amp;" unchanged', () => {
		expect(saveTyped('&amp;')).toBe('&amp;');
	});

	it('a typed save loads back to the same text', () => {
		for (const typed of ['R&D', '<3', 'a < b', 'AT&T', '&amp;', '<b>x</b>', '> not a quote']) {
			expect(loadAndSave(saveTyped(typed)).text).toBe(typed);
		}
	});
});

describe('stored Markdown loads and saves unchanged', () => {
	it.each(['R&D', 'R&D &amp; ops', 'AT&T', '?a=1&b=2', 'a &copy; b', '&lt;3', 'R&D &#169; &#38;'])(
		'%s',
		(stored) => {
			const { text, saved } = loadAndSave(stored);
			expect(text).toBe(stored);
			expect(saved).toBe(stored);
		}
	);

	it('keeps & in links, code spans and code blocks', () => {
		expect(loadAndSave('[x](https://a.com/?a=1&b=2)').saved).toBe('[x](https://a.com/?a=1&b=2)');
		expect(loadAndSave('`a&b <c>`').saved).toBe('`a&b <c>`');
		expect(loadAndSave('```\na&amp;b <i>\n```').saved).toBe('```\na&amp;b <i>\n```');
	});

	it('keeps & as written in bare URLs and autolinks', () => {
		for (const stored of [
			'https://a.com/?a=1&amp;b=2',
			'<https://a.com/?a=1&b=2>',
			'www.a.com/?a&lt;b'
		]) {
			const { text } = loadAndSave(stored);
			expect(text).toBe(stored.replace(/^<|>$/g, ''));
		}
	});

	it('keeps formatting between a legacy &lt; + letter and a later &gt;', () => {
		// Pre-#1421 saves wrote every < and > as &lt; / &gt;.
		for (const stored of [
			'if a&lt;b then **important** and c&gt;d',
			'x&lt;y [site](https://a.com) z&gt;w',
			'p&lt;q `code` r&gt;s'
		]) {
			expect(loadAndSave(stored).saved).toBe(stored);
		}
	});

	it('a stored tag run with a named entity loads and saves unchanged', () => {
		for (const stored of ['&lt;a &copy; b&gt;', '&lt;a &apos;x&apos; &nbsp;&gt;']) {
			expect(loadAndSave(stored).saved).toBe(stored);
		}
	});

	it('decodes the forms a save writes: a tag run and a lone &lt; + tag-start', () => {
		// Also how pre-#1421 saves (`<b>` stored as `&lt;b&gt;`) load.
		expect(loadAndSave('&lt;b&gt;x&lt;/b&gt;')).toEqual({
			text: '<b>x</b>',
			saved: '&lt;b&gt;x&lt;/b&gt;'
		});
		// Accepted trade-off: an entity typed as text before a letter loads decoded.
		expect(loadAndSave('&lt;b')).toEqual({ text: '<b', saved: '&lt;b' });
	});

	it('keeps formatting and & together', () => {
		expect(loadAndSave('**R&D** and *AT&T*').saved).toBe('**R&D** and *AT&T*');
	});
});

describe('typed HTML never comes back out as raw HTML', () => {
	const payloads = [
		'<img src=x onerror=alert(1)>',
		'<!-- hidden -->',
		'<a href=javascript:alert(1)>x</a>',
		'<script>alert(1)</script>',
		'</p><div>x</div>',
		'<custom:payload>'
	];

	it.each(payloads)('%s', (typed) => {
		const saved = saveTyped(typed);
		// Save -> re-load -> save is stable and shows the typed text.
		const reloaded = loadAndSave(saved);
		expect(reloaded.text).toBe(typed);
		expect(reloaded.saved).toBe(saved);
		// Render with the page parser (no sanitizer): no element, comment or link.
		const html = renderer.parse(saved) as string;
		expect(html).not.toMatch(/<(img|a|script|div)\b/i);
		expect(html).not.toContain('<!--');
		expect(html).toMatch(/^<p>[^<]*<\/p>\n?$/);
	});

	it('a typed ">" at the start of a line stays a paragraph', () => {
		const saved = saveTyped('> not a quote');
		expect(renderer.parse(saved)).not.toContain('<blockquote>');
	});
});

describe('marked instances', () => {
	it('the editor parses with its own Marked instance, not a global singleton', () => {
		const editor = newEditor();
		const instance = editor.markdown?.instance;
		editor.destroy();
		// The app's own Marked class: Tiptap's fallback is the module-level
		// `marked` of its bundled copy, which is not an instance of it.
		expect(instance).toBeInstanceOf(Marked);
		expect((instance as Marked).defaults.breaks).toBe(true);
	});

	// Guards the app's own marked copy (used by MarkdownContent and others):
	// building the editor's instance must not `use`/`setOptions` the global.
	// It cannot see Tiptap's bundled marked 17 copy; the instance test above
	// covers Tiptap falling back to that one.
	it("the app's global marked defaults stay untouched", () => {
		loadAndSave('R&D');
		expect(marked.defaults.breaks).toBe(globalBreaksBefore);
		expect(marked.defaults.tokenizer).toBe(globalTokenizerBefore);
	});
});
