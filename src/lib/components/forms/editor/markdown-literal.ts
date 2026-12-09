// src/lib/components/forms/editor/markdown-literal.ts
/**
 * Make the Tiptap Markdown round-trip literal for `&`, `<` and `>` (#1421).
 *
 * Tiptap decodes HTML entities in text on load (`&amp;` -> `&`) and encodes
 * them again on save (`&` -> `&amp;`, `<` -> `&lt;`, `>` -> `&gt;`). The
 * backend stores Markdown as typed, so the editor itself put `&amp;` into every
 * description saved from the web UI. Tiptap has no option for this, so this
 * module installs two halves. They only work together.
 *
 * SAVE (this file): wraps the manager's text encoder.
 * - `&` and `>` stay raw. A `<` that cannot open HTML (`<3`, `a < b`) stays raw.
 * - A `<` that can open HTML (the next character is a letter, `/`, `!` or `?`)
 *   is saved as `&lt;`. This covers a tag, a comment, a processing instruction
 *   and an autolink.
 * - A tag-shaped run `<...>` on one line is saved as `&lt;...&gt;`. A raw `>`
 *   there could end up inside a bare-URL link (`<https://x>`).
 * - In a run body, an `&` that starts an entity Tiptap decodes (`&amp;`, `&lt;`,
 *   `&gt;`, `&quot;`, numeric) is saved as `&amp;`. Any other `&` stays raw.
 *   So a typed `&copy;` in a run renders as the copyright sign, but a typed
 *   `&quot;` renders as written (accepted, #1421).
 * - A line-start `>` is saved as `\>`, because it would open a blockquote.
 * - The code uses entities and not `\<`. The backend sanitizer (nh3) strips
 *   `\<word>` as a tag, and the backend Markdown renderers do not treat `\<` as
 *   an escape.
 * - A paragraph that holds only unmarked `&nbsp;`, whitespace and hard breaks
 *   gets `\&nbsp;`, because Tiptap drops a paragraph whose Markdown is only
 *   `&nbsp;`. The Python renderer shows the backslash (accepted). A trailing
 *   hard break in that paragraph is saved as `<br>` so that it is not lost.
 *
 * LOAD (`markdown-literal-load.ts`): gives the editor its own `Marked` instance
 * and wraps the manager's `parse`.
 * - The text tokenizers escape every `&` except the forms SAVE writes. So
 *   Tiptap's decode gives back the source, and `&amp;` written in the source
 *   stays `&amp;` in the editor.
 * - A saved tag run (`&lt;b&gt;`) is one text token, so a URL inside it is not
 *   linked. Raw `_`, `*`, `~` and backticks may be in the run body, unless a
 *   lex of the body finds real Markdown.
 * - A lone `&lt;` before a URL or an email is one text token up to the next
 *   space. Without this, a typed `<https://x.com` would become a link.
 * - A legacy save wrote `a&lt;b then *x* c&gt;d`. After `parse`, the `&gt;`
 *   becomes `>` if the `&lt;` + letter is on the same line. The formatting stays.
 *
 * Load content with `editor.commands.setContent(md, { contentType: 'markdown' })`
 * (MarkdownEditor.svelte does). Tiptap parses initial constructor content inside
 * its own `onBeforeCreate`, before the `parse` wrapper exists, so that content
 * would skip the legacy `&gt;` step.
 *
 * Both SAVE and LOAD replace a private MarkdownManager member. If a Tiptap
 * upgrade renames one, `installLiteralTextEncoder` throws in dev and test. In
 * production it logs, and `LiteralMarkdown` turns the load half off too. Then
 * the editor uses Tiptap's own (entity-encoding) round-trip, and the two
 * styles are not mixed.
 */
import { Markdown } from '@tiptap/markdown';
import type { JSONContent } from '@tiptap/core';
import { closeLegacyGt, disableLiteralLoad } from './markdown-literal-load';

export {
	createEditorMarked,
	disableLiteralLoad,
	loneOpenerLinkText,
	protectFromEntityDecode,
	savedTagRunText
} from './markdown-literal-load';

/** The MarkdownManager members this module depends on (private in Tiptap's types). */
interface MarkdownManagerInternals {
	codeTypes: Set<string>;
	encodeTextForMarkdown: (text: string, node: TextNodeLike, parentNode?: ParentNodeLike) => string;
	escapeMarkdownSyntax: (text: string) => string;
	parse: (markdown: string) => JSONContent;
}

interface TextNodeLike {
	marks?: Array<string | { type: string }>;
}

interface ParentNodeLike {
	type?: string;
	content?: Array<{ type?: string; text?: string; marks?: unknown[] }>;
}

/** `<` followed by a character that can start a tag, comment, PI or autolink. */
const HTML_OPENER = /<(?=[A-Za-z/!?])/g;
/** An `&` that starts an entity Tiptap's decode turns into a character. */
const DECODED_ENTITY_AMP = /&(?=(?:amp|lt|gt|quot|#\d{1,7}|#[xX][0-9a-fA-F]{1,6});)/g;
/** A tag-shaped run on one line: `<` + tag-start ... first `>`. */
const TAG_RUN = /<([A-Za-z/!?][^<>\n]*)>/g;
/** Only `&nbsp;` and whitespace: Tiptap would serialize the paragraph as empty. */
const ONLY_NBSP = /^(?:\s*&nbsp;)+\s*$/;
const NBSP_OR_SPACE = /^(?:\s|&nbsp;)*$/;
/** `>` at the start of a line (after optional indentation) opens a blockquote. */
const LINE_START_GT = /(^|\n)([ \t]*)>/g;

/**
 * True when `node` starts a line: only whitespace-only text nodes (Tiptap writes
 * no delimiters for their transient marks) sit between it and the block start
 * or the last hard break. When the node is not found in the parent, true
 * (escaping is safe).
 */
function startsLine(node: TextNodeLike, parentNode: ParentNodeLike | undefined): boolean {
	const children = parentNode?.content ?? [];
	const index = children.indexOf(node as (typeof children)[number]);
	// Tiptap drops the marks of a whitespace-only text node, so it does not count.
	for (let i = index - 1; i >= 0; i--) {
		const before = children[i];
		if (before.type === 'hardBreak') return true;
		if (before.type !== 'text' || (before.text ?? '').trim() !== '') return false;
	}
	return true;
}

/**
 * True when a paragraph holds only unmarked `&nbsp;`, whitespace and hard
 * breaks: Tiptap would drop its Markdown as empty unless the `&nbsp;` are
 * escaped. A marked child that holds `&nbsp;` (bold `&nbsp;`) keeps the paragraph
 * non-empty. A marked child that holds only whitespace does not: Tiptap drops its marks.
 */
export function isNbspOnlyParagraph(parentNode: ParentNodeLike | undefined): boolean {
	const children = parentNode?.content ?? [];
	return (
		children.every(
			(child) =>
				child.type === 'hardBreak' ||
				(child.type === 'text' &&
					(!child.marks?.length || (child.text ?? '').trim() === '') &&
					NBSP_OR_SPACE.test(child.text ?? ''))
		) && children.some((child) => child.type === 'text' && ONLY_NBSP.test(child.text ?? ''))
	);
}

/**
 * One `<br>` for each trailing hard break, on the last text node of an
 * `&nbsp;`-only paragraph (Tiptap trims those breaks), else an empty string.
 */
function trailingBreakFor(node: TextNodeLike, parentNode: ParentNodeLike | undefined): string {
	const children = parentNode?.content ?? [];
	if (children[children.length - 1]?.type !== 'hardBreak') return '';
	const lastText = children.findLast((child) => child.type === 'text');
	if (lastText !== (node as unknown)) return '';
	let breaks = 0;
	while (children[children.length - 1 - breaks]?.type === 'hardBreak') breaks++;
	return '<br>'.repeat(breaks);
}

/**
 * Escape plain (non-code) text for Markdown while keeping `&`, `>` and a
 * harmless `<` literal. `escapeMarkdownSyntax` is Tiptap's own backslash
 * escaper for `\ ` * _ [ ] ~`.
 */
export function escapeLiteralText(
	text: string,
	escapeMarkdownSyntax: (t: string) => string,
	nbspOnlyParagraph = false,
	atLineStart = true
): string {
	if (nbspOnlyParagraph && ONLY_NBSP.test(text)) return text.replace(/&nbsp;/g, '\\&nbsp;');
	return escapeMarkdownSyntax(text)
		.replace(
			TAG_RUN,
			(_run, body: string) => `&lt;${body.replace(DECODED_ENTITY_AMP, '&amp;')}&gt;`
		)
		.replace(HTML_OPENER, '&lt;')
		.replace(LINE_START_GT, (all, start: string, indent: string, offset: number) =>
			offset === 0 && !atLineStart ? all : `${start}${indent}\\>`
		);
}

function isInsideCode(
	codeTypes: Set<string>,
	node: TextNodeLike,
	parentNode: ParentNodeLike | undefined
): boolean {
	if (parentNode?.type != null && codeTypes.has(parentNode.type)) return true;
	return (node.marks ?? []).some((m) => codeTypes.has(typeof m === 'string' ? m : m.type));
}

function hasInternals(manager: unknown): manager is MarkdownManagerInternals {
	if (typeof manager !== 'object' || manager === null) return false;
	const m = manager as Partial<MarkdownManagerInternals>;
	return (
		typeof m.encodeTextForMarkdown === 'function' &&
		typeof m.escapeMarkdownSyntax === 'function' &&
		typeof m.parse === 'function' &&
		m.codeTypes instanceof Set
	);
}

const SHAPE_ERROR =
	'[markdown-literal] @tiptap/markdown MarkdownManager no longer has encodeTextForMarkdown/' +
	'escapeMarkdownSyntax/parse/codeTypes; the literal "&" round-trip (#1421) cannot be installed.';

/**
 * Replace the manager's text encoder with the literal one and return true.
 * When the manager shape changed: throws in dev and test; in production logs,
 * leaves Tiptap's default encoder in place and returns false.
 */
export function installLiteralTextEncoder(manager: unknown): boolean {
	if (!hasInternals(manager)) {
		if (import.meta.env.DEV || import.meta.env.MODE === 'test') throw new Error(SHAPE_ERROR);
		console.error(SHAPE_ERROR);
		return false;
	}
	const escapeMarkdownSyntax = manager.escapeMarkdownSyntax.bind(manager);
	const codeTypes = manager.codeTypes;
	manager.encodeTextForMarkdown = (text, node, parentNode) => {
		if (isInsideCode(codeTypes, node, parentNode)) return text;
		const nbspOnly = isNbspOnlyParagraph(parentNode);
		const escaped = escapeLiteralText(
			text,
			escapeMarkdownSyntax,
			nbspOnly,
			startsLine(node, parentNode)
		);
		return nbspOnly ? escaped + trailingBreakFor(node, parentNode) : escaped;
	};
	return true;
}

/**
 * Wrap the manager's `parse` so a legacy `&gt;` after a `&lt;` + tag-start
 * loads as `>` (see the LOAD notes above). Call after a true result from
 * `installLiteralTextEncoder`, which checks the manager shape.
 */
export function installLiteralParse(manager: unknown): void {
	if (!hasInternals(manager)) return;
	const parse = manager.parse.bind(manager);
	const codeTypes = manager.codeTypes;
	manager.parse = (markdown) => closeLegacyGt(parse(markdown), codeTypes);
}

/** The Tiptap Markdown extension with the literal round-trip installed. */
export const LiteralMarkdown = Markdown.extend({
	onBeforeCreate(event) {
		this.parent?.(event);
		if (installLiteralTextEncoder(this.editor.markdown)) {
			installLiteralParse(this.editor.markdown);
		} else if (this.options.marked) {
			disableLiteralLoad(this.options.marked);
		}
	}
});
