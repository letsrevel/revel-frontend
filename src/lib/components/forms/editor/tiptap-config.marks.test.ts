// src/lib/components/forms/editor/tiptap-config.marks.test.ts
// Bold / italic whose delimiters would not parse round-trip through the REAL editor (#1423).
import { describe, it, expect } from 'vitest';
import { Editor, type JSONContent } from '@tiptap/core';
import { Marked } from 'marked';
import { createEditorExtensions } from './tiptap-config';

type Piece = string | { t: string; m: string[] } | { br: true };

const renderer = new Marked({ gfm: true, breaks: true });

function newEditor(): Editor {
	return new Editor({
		element: document.createElement('div'),
		extensions: createEditorExtensions()
	});
}

function paragraph(pieces: Piece[]): JSONContent {
	const content = pieces.map((p): JSONContent => {
		if (typeof p === 'string') return { type: 'text', text: p };
		if ('br' in p) return { type: 'hardBreak' };
		return { type: 'text', text: p.t, marks: p.m.map((type) => ({ type })) };
	});
	return { type: 'doc', content: [{ type: 'paragraph', content }] };
}

function save(doc: JSONContent): string {
	const editor = newEditor();
	editor.commands.setContent(doc);
	const out = editor.getMarkdown().trimEnd();
	editor.destroy();
	return out;
}

/** Load Markdown; return the inline pieces as [text, sorted marks] with equal neighbours merged. */
function load(markdown: string): { flat: string[]; saved: string; json: string } {
	const editor = newEditor();
	editor.commands.setContent(markdown, { contentType: 'markdown' });
	const json = JSON.stringify(editor.getJSON());
	const saved = editor.getMarkdown().trimEnd();
	const inline = editor.getJSON().content?.[0]?.content ?? [];
	const flat = inline.map((n) =>
		n.type === 'text'
			? `${n.text}|${(n.marks ?? [])
					.map((m) => m.type)
					.sort()
					.join('+')}`
			: (n.type ?? '')
	);
	editor.destroy();
	return { flat, saved, json };
}

/** The same shape for the source doc (text pieces with their marks). */
function expectedFlat(pieces: Piece[]): string[] {
	return pieces.map((p) =>
		typeof p === 'string'
			? `${p}|`
			: 'br' in p
				? 'hardBreak'
				: `${p.t}|${[...p.m].sort().join('+')}`
	);
}

function roundTrip(pieces: Piece[], expectedSaved: string): void {
	const saved = save(paragraph(pieces));
	expect(saved).toBe(expectedSaved);
	const loaded = load(saved);
	expect(loaded.flat).toEqual(expectedFlat(pieces));
	expect(loaded.saved).toBe(saved);
}

const B = (t: string): Piece => ({ t, m: ['bold'] });
const I = (t: string): Piece => ({ t, m: ['italic'] });
const S = (t: string): Piece => ({ t, m: ['strike'] });
const BI = (t: string): Piece => ({ t, m: ['bold', 'italic'] });

describe('spans that fail the flanking rules are saved as HTML (#1423)', () => {
	it('bold "<" then "b>"', () => {
		roundTrip([B('<'), 'b>'], '<strong><</strong>b>');
		expect(renderer.parse('<strong><</strong>b>')).toContain('<strong>');
	});

	it('bold "x." then "y"', () => {
		roundTrip([B('x.'), 'y'], '<strong>x.</strong>y');
		expect(renderer.parse('<strong>x.</strong>y')).toContain('<strong>x.</strong>');
	});

	it('"a" then italic ".x"', () => {
		roundTrip(['a', I('.x')], 'a<em>.x</em>');
		expect(renderer.parse('a<em>.x</em>')).toContain('<em>');
	});

	it('strike keeps ~~ even when it cannot close (known limit: the backend strips <del>)', () => {
		expect(save(paragraph([S('x.'), 'y']))).toBe('~~x.~~y');
	});

	it('a strike delimiter next to a bold span counts as punctuation', () => {
		roundTrip([S('a'), B('.x')], '~~a~~**.x**');
	});

	it('bold + italic "x." then "y" (one run)', () => {
		roundTrip([BI('x.'), 'y'], '<strong><em>x.</em></strong>y');
	});

	it('span next to a hard break', () => {
		roundTrip(['a', I('.x'), { br: true }, 'c'], 'a<em>.x</em>\nc');
	});

	it('span at the end of the paragraph keeps Markdown', () => {
		roundTrip(['a ', B('x.')], 'a **x.**');
	});

	it('span after a hard break keeps Markdown', () => {
		roundTrip(['a', { br: true }, I('.x')], 'a\n*.x*');
	});

	it('span split by a hard break', () => {
		roundTrip([B('x.'), { br: true }, B('y.'), 'z'], '**x.**\n<strong>y.</strong>z');
		roundTrip([B('x'), { br: true }, B('.y'), 'z'], '**x**\n**.y**z');
	});

	it('whitespace inside the span goes outside the delimiters', () => {
		const saved = save(paragraph(['a', B(' x.'), 'y']));
		expect(saved).toBe('a <strong>x.</strong>y');
		expect(load(saved).saved).toBe(saved);
		expect(load(saved).flat).toEqual(['a |', 'x.|bold', 'y|']);
		roundTrip(['a ', B('x.'), ' y'], 'a **x.** y');
	});

	it('span next to a link', () => {
		const doc: JSONContent = {
			type: 'doc',
			content: [
				{
					type: 'paragraph',
					content: [
						{ type: 'text', text: 'a' },
						{ type: 'text', text: '.x', marks: [{ type: 'italic' }] },
						{
							type: 'text',
							text: 'y',
							marks: [{ type: 'link', attrs: { href: 'https://example.com' } }]
						}
					]
				}
			]
		};
		const saved = save(doc);
		const again = load(saved);
		expect(again.saved).toBe(saved);
		expect(again.flat).toEqual(['a|', '.x|italic', 'y|link']);
	});
});

describe('known limits and ordering (review findings)', () => {
	it('a span that holds a link keeps ** (HTML would not parse the link)', () => {
		const saved = save(linkDoc());
		expect(saved).not.toContain('<strong>');
		expect(saved).toContain('[docs](https://x.com)');
	});

	it('a span that holds code or strike keeps its delimiters', () => {
		expect(save(paragraph(['a', { t: '.x', m: ['bold', 'strike'] }, 'b']))).toBe('a**~~.x~~**b');
		expect(save(paragraph(['a', { t: '.x', m: ['italic', 'code'] }, 'b']))).not.toContain('<em>');
	});

	it('bold that continues after an italic that ends uses Tiptap order (one * run)', () => {
		roundTrip(
			['see', { t: '.x', m: ['bold', 'italic'] }, B(' now')],
			'see<strong><em>.x</em> now</strong>'
		);
	});
});

function linkDoc(): JSONContent {
	return {
		type: 'doc',
		content: [
			{
				type: 'paragraph',
				content: [
					{ type: 'text', text: 'see' },
					{
						type: 'text',
						text: 'docs',
						marks: [{ type: 'bold' }, { type: 'link', attrs: { href: 'https://x.com' } }]
					},
					{ type: 'text', text: ' now', marks: [{ type: 'bold' }] }
				]
			}
		]
	};
}

describe('round 2 review findings', () => {
	it('a flagged span with escaped text keeps ** and does not grow backslashes', () => {
		const pieces: Piece[] = ['see', B('.a_b*c'), 'x'];
		const saved = save(paragraph(pieces));
		expect(saved).not.toContain('<strong>');
		const once = load(saved);
		const twice = load(once.saved);
		// The bold is lost (known limit) but the text settles: no growth after the first cycle.
		expect(twice.saved).toBe(once.saved);
		expect(load(twice.saved).saved).toBe(once.saved);
		expect(saved.match(/\\/g)?.length).toBe(2);
	});

	it('a cloned span keeps its place in the parent: no needless \\> on a later node', () => {
		const saved = save(paragraph(['see', B('.x'), 'y ', I('> z')]));
		expect(saved).toContain('<strong>.x</strong>');
		expect(saved).not.toContain('\\>');
	});

	it('bold and italic that close together keep Tiptap close order', () => {
		const pieces: Piece[] = [I('a'), BI('.x'), 'y'];
		const saved = save(paragraph(pieces));
		expect(saved).toBe('<em>a<strong>.x</strong></em>y');
		const again = load(saved);
		expect(again.saved).toBe(saved);
		expect(again.flat).toEqual(expectedFlat(pieces));
	});
});

describe('CodeRabbit findings', () => {
	it('an inner italic survives when the enclosing bold becomes HTML', () => {
		const pieces: Piece[] = [B('a '), BI('x'), B(' y.'), 'z'];
		roundTrip(pieces, '<strong>a <em>x</em> y.</strong>z');
	});

	it.each([
		['R&amp;D.', '<strong>R&amp;amp;D.</strong>y'],
		['R&lt;D.', '<strong>R&amp;lt;D.</strong>y'],
		['R&D.', '<strong>R&amp;D.</strong>y'],
		['&copy 2026.', '<strong>&amp;copy 2026.</strong>y'],
		['R&lt3.', '<strong>R&amp;lt3.</strong>y'],
		// A tag-shaped run is left to the literal encoder: its `&` is not encoded twice.
		['<x &>.', '<strong>&lt;x &&gt;.</strong>y'],
		['<x &amp;>.', '<strong>&lt;x &amp;amp;&gt;.</strong>y']
	])('literal text %s inside a flagged span round-trips', (typed, expected) => {
		roundTrip([B(typed), 'y'], expected);
	});
});

describe('spans that pass keep their Markdown delimiters', () => {
	it.each([
		[[B('x'), ' y'], '**x** y'],
		[[B('x.'), ' y'], '**x.** y'],
		[['a ', B('b'), ' c'], 'a **b** c'],
		[[B('R&D')], '**R&D**'],
		[['a ', I('b'), ' c'], 'a *b* c'],
		[[S('b')], '~~b~~'],
		[[BI('x')], '***x***'],
		[[B('a'), I('b')], '**a***b*']
	] as Array<[Piece[], string]>)('%j', (pieces, expected) => {
		roundTrip(pieces, expected);
	});

	it('renders strong and em from the Markdown form', () => {
		expect(renderer.parse('a **b** c *d*')).toContain('<strong>b</strong>');
		expect(renderer.parse('a **b** c *d*')).toContain('<em>d</em>');
	});
});

describe('the flag never reaches the editor document', () => {
	it('keeps mark attrs clean after a save', () => {
		const editor = newEditor();
		editor.commands.setContent(paragraph([B('x.'), 'y']));
		editor.getMarkdown();
		expect(JSON.stringify(editor.getJSON())).not.toContain('htmlFallback');
		editor.destroy();
	});
});
