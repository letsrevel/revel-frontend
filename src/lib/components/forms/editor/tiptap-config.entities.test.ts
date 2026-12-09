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
	it.each(['R&D', '<3', 'AT&T', '?a=1&b=2', 'Tom & Jerry <3 you', 'a >= b'])('%s', (typed) => {
		expect(saveTyped(typed)).toBe(typed);
	});

	it('saves a typed literal "&amp;" unchanged', () => {
		expect(saveTyped('&amp;')).toBe('&amp;');
	});

	it('a typed save loads back to the same text', () => {
		for (const typed of ['R&D', '<3', 'AT&T', '&amp;', '<b>x</b>', '> not a quote']) {
			expect(loadAndSave(saveTyped(typed)).text).toBe(typed);
		}
	});
});

describe('stored Markdown loads and saves unchanged', () => {
	it.each(['R&D', 'R&D &amp; ops', 'AT&T', '?a=1&b=2', 'a &copy; b', '&lt;b&gt;'])(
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
		expect(instance).not.toBe(marked);
		expect((instance as Marked).defaults.breaks).toBe(true);
	});

	it('the global marked defaults stay untouched', () => {
		loadAndSave('R&D');
		expect(marked.defaults.breaks).toBe(globalBreaksBefore);
		expect(marked.defaults.tokenizer).toBe(globalTokenizerBefore);
	});
});
