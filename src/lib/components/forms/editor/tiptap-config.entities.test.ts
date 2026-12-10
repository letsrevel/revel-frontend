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

/** True when loading the Markdown gives any text with a link mark. */
function hasLinkMark(markdown: string): boolean {
	const editor = newEditor();
	editor.commands.setContent(markdown, { contentType: 'markdown' });
	const found = JSON.stringify(editor.getJSON()).includes('"type":"link"');
	editor.destroy();
	return found;
}

/** Save a doc with one paragraph made of the given inline nodes. */
function saveInline(content: JSONContent[]): string {
	const editor = newEditor();
	editor.commands.setContent({ type: 'doc', content: [{ type: 'paragraph', content }] });
	const saved = editor.getMarkdown().trimEnd();
	editor.destroy();
	return saved;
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

	it('saves a bold &nbsp; without a backslash (#1425)', () => {
		const saved = saveInline([{ type: 'text', text: '&nbsp;', marks: [{ type: 'bold' }] }]);
		expect(saved).toBe('**&nbsp;**');
		expect(loadAndSave(saved)).toEqual({ text: '&nbsp;', saved });
	});

	it('keeps the trailing hard break of an &nbsp; paragraph (#1425)', () => {
		const saved = saveInline([{ type: 'text', text: '&nbsp;' }, { type: 'hardBreak' }]);
		expect(saved).toBe('\\&nbsp;<br>');
		const editor = newEditor();
		editor.commands.setContent(saved, { contentType: 'markdown' });
		expect(JSON.stringify(editor.getJSON().content?.[0]?.content)).toBe(
			JSON.stringify([{ type: 'text', text: '&nbsp;' }, { type: 'hardBreak' }])
		);
		editor.destroy();
		expect(loadAndSave(saved).saved).toBe(saved);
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

	it.each(['<b *x*>', '<a_b *c*>', '<b> then &gt; y'])(
		'a typed tag run with escaped Markdown characters round-trips: %s',
		(typed) => {
			// SAVE writes `\*x\*`: that is an escape, not emphasis, so the run stays one run.
			const saved = saveTyped(typed);
			expect(loadAndSave(saved)).toEqual({ text: typed, saved });
		}
	);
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
		// Pre-#1421 saves wrote every < and > as &lt; / &gt;. The editor shows < and >,
		// keeps the formatting, and the next save writes the > raw (one byte change).
		for (const [stored, text, saved] of [
			['if a&lt;b then **important** and c&gt;d', 'if a<b then important and c>d', null],
			['x&lt;y [site](https://a.com) z&gt;w', 'x<y site z>w', null],
			['p&lt;q `code` r&gt;s', 'p<q code r>s', null],
			['a&lt;b then *x* c&gt;d', 'a<b then x c>d', 'a&lt;b then *x* c>d']
		] as const) {
			const first = loadAndSave(stored);
			expect(first.text).toBe(text);
			expect(first.saved).toBe(saved ?? stored.replace(/&gt;(?=\w)/, '>'));
			expect(renderer.parse(first.saved)).toBe(renderer.parse(stored));
			expect(loadAndSave(first.saved)).toEqual(first);
		}
	});

	it('loads only the first &gt; after a legacy &lt; + letter, and only on the same line', () => {
		expect(loadAndSave('a&lt;b c&gt;d e&gt;f').text).toBe('a<b c>d e&gt;f');
		expect(loadAndSave('a&lt;b\nc&gt;d').text).toBe('a<b\nc&gt;d');
		expect(loadAndSave('a&lt;3 *x* c&gt;d').text).toBe('a&lt;3 x c&gt;d');
		expect(loadAndSave('`a<b` *x* c&gt;d').text).toBe('a<b x c&gt;d');
	});

	it('a typed < without a closer before a URL or email stays text (#1424)', () => {
		for (const typed of [
			'see <https://x.com',
			'see <www.x.com',
			'a <first_last@x.com',
			'x <a@b.co'
		]) {
			const saved = saveTyped(typed);
			// Tiptap escapes a Markdown `_` on save.
			expect(saved).toBe(typed.replace('<', '&lt;').replace('_', '\\_'));
			const loaded = loadAndSave(saved);
			expect(loaded).toEqual({ text: typed, saved });
			expect(hasLinkMark(saved)).toBe(false);
		}
	});

	it('a stored &lt; + URL loads as one plain text, with underscores kept', () => {
		const stored = 'go &lt;https://x.com/a_b_c?q=1&b=2 now';
		const first = loadAndSave(stored);
		expect(first.text).toBe('go <https://x.com/a_b_c?q=1&b=2 now');
		expect(first.saved).toBe('go &lt;https://x.com/a\\_b\\_c?q=1&b=2 now');
		expect(loadAndSave(first.saved)).toEqual(first);
		expect(hasLinkMark(stored)).toBe(false);
	});

	it('a saved run with raw _ or * in its body loads as text (#1425)', () => {
		for (const [stored, text] of [
			['&lt;my_tag&gt;', '<my_tag>'],
			['&lt;a*b&gt;', '<a*b>'],
			['&lt;first_last@x.com&gt;', '<first_last@x.com>'],
			['&lt;a_b c_d&gt; and &lt;e~f&gt;', '<a_b c_d> and <e~f>']
		]) {
			const loaded = loadAndSave(stored);
			expect(loaded.text).toBe(text);
			// The email is not in this check: its re-saved `\_` changes where marked links it.
			if (!stored.includes('@')) expect(renderer.parse(loaded.saved)).toBe(renderer.parse(stored));
			expect(loadAndSave(loaded.saved)).toEqual(loaded);
			expect(hasLinkMark(stored)).toBe(false);
		}
	});

	it('a legacy &lt; ... &gt; around real Markdown keeps the formatting', () => {
		expect(loadAndSave('&lt;b *x*&gt;').text).toBe('<b x>');
		expect(loadAndSave('&lt;b `c`&gt;').text).toBe('<b c>');
		expect(loadAndSave('&lt;b **x**&gt;').text).toBe('<b x>');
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

describe('review fixes (#1423 follow-up)', () => {
	it('a typed <https://x.com followed by bold text keeps the bold', () => {
		const saved = saveInline([
			{ type: 'text', text: 'a <https://x.com' },
			{ type: 'text', text: 'bold', marks: [{ type: 'bold' }] }
		]);
		const editor = newEditor();
		editor.commands.setContent(saved, { contentType: 'markdown' });
		expect(JSON.stringify(editor.getJSON())).toContain('"type":"bold"');
		editor.destroy();
		expect(loadAndSave(saved).saved).toBe(saved);
	});

	it('a > at the start of a later text node is not escaped', () => {
		const saved = saveInline([
			{ type: 'text', text: 'x', marks: [{ type: 'bold' }] },
			{ type: 'text', text: ' > end' }
		]);
		expect(saved).toBe('**x** > end');
		expect(saveInline([{ type: 'text', text: '> a' }])).toBe('\\> a');
		expect(
			saveInline([
				{ type: 'text', text: 'a' },
				{ type: 'hardBreak' },
				{ type: 'text', text: '> b' }
			])
		).toBe('a\n\\> b');
	});

	it('keeps every trailing hard break of an &nbsp; paragraph', () => {
		const saved = saveInline([
			{ type: 'text', text: '&nbsp;' },
			{ type: 'hardBreak' },
			{ type: 'hardBreak' }
		]);
		expect(saved).toBe('\\&nbsp;<br><br>');
		const editor = newEditor();
		editor.commands.setContent(saved, { contentType: 'markdown' });
		expect(editor.getJSON().content?.[0]?.content?.map((n) => n.type)).toEqual([
			'text',
			'hardBreak',
			'hardBreak'
		]);
		editor.destroy();
		expect(loadAndSave(saved).saved).toBe(saved);
	});

	it('a typed <b, bold text and a typed &gt; is byte-stable with no backslash', () => {
		const saved = saveInline([
			{ type: 'text', text: 'a <b then ' },
			{ type: 'text', text: 'x', marks: [{ type: 'bold' }] },
			{ type: 'text', text: ' &gt; end' }
		]);
		expect(saved).not.toContain('\\>');
		const once = loadAndSave(saved);
		expect(once.saved).not.toContain('\\>');
		expect(loadAndSave(once.saved).saved).toBe(once.saved);
	});

	it('a link right after a typed <https://x.com keeps its link mark', () => {
		const saved = saveInline([
			{ type: 'text', text: 'a <https://x.com' },
			{
				type: 'text',
				text: 'docs',
				marks: [{ type: 'link', attrs: { href: 'https://y.com' } }]
			},
			{ type: 'text', text: ' end' }
		]);
		const editor = newEditor();
		editor.commands.setContent(saved, { contentType: 'markdown' });
		expect(JSON.stringify(editor.getJSON())).toContain('https://y.com');
		editor.destroy();
		expect(loadAndSave(saved).saved).toBe(saved);
	});

	it('a typed <me@x.com_ stays text', () => {
		const saved = saveTyped('a <me@x.com_ b');
		expect(hasLinkMark(saved)).toBe(false);
		expect(loadAndSave(saved)).toEqual({ text: 'a <me@x.com_ b', saved });
	});

	it.each(['a <https://x.com* b', 'a <https://x.com_ b', 'a <https://x.com~ b'])(
		'a typed %s keeps its escape whole and does not grow backslashes',
		(typed) => {
			const saved = saveTyped(typed);
			expect(loadAndSave(saved)).toEqual({ text: typed, saved });
		}
	);

	it('a > after a whitespace-only marked node still starts the line', () => {
		const saved = saveInline([
			{ type: 'text', text: ' ', marks: [{ type: 'bold' }] },
			{ type: 'text', text: '> quote' }
		]);
		expect(renderer.parse(saved)).not.toContain('<blockquote>');
		expect(loadAndSave(saved).text.trim()).toBe('> quote');
	});

	it('a whitespace-only marked node before &nbsp; keeps the &nbsp;', () => {
		const saved = saveInline([
			{ type: 'text', text: ' ', marks: [{ type: 'bold' }] },
			{ type: 'text', text: '&nbsp;' }
		]);
		expect(saved).not.toBe('');
		expect(loadAndSave(saved).text.trim()).toBe('&nbsp;');
	});
});
