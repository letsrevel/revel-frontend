// src/lib/components/forms/editor/markdown-literal-load.ts
/**
 * The LOAD half of the literal `&` / `<` / `>` round-trip (#1421, #1424, #1425).
 * `markdown-literal.ts` explains the whole design and installs both halves.
 *
 * - A `Marked` instance for the editor with text tokenizers that pre-escape
 *   every `&` except the forms SAVE writes, so Tiptap's entity decode gives
 *   back the source text.
 * - Two forms are loaded as ONE plain text token, so marked cannot split them:
 *   a saved tag run (`&lt;b&gt;`), and a lone `&lt;` + URL or email that GFM
 *   would link (`&lt;https://x.com`, up to the next space).
 * - A wrapper for the manager's `parse`: a `&gt;` that a legacy save wrote
 *   after a `&lt;` + tag-start, with formatting between them, becomes `>`.
 */
import { Marked, Tokenizer, type Token, type Tokens } from 'marked';
import { type MarkdownExtensionOptions } from '@tiptap/markdown';
import type { JSONContent } from '@tiptap/core';

/** Own plain instance: judges what is real Markdown. Never the global `marked`. */
const plainMarked = new Marked({ gfm: true });

/**
 * The saved form of a tag run, at the start of the source. SAVE never leaves a
 * raw `&lt;` or `&gt;` in a run body (it writes `&amp;lt;`), so excluding
 * `&lt;` still matches every run SAVE writes, and it makes a scan for an
 * opener with no closer stop at the next opener instead of rescanning the
 * rest of a long line for every opener on it (linear, not quadratic). The
 * body may hold raw `_ * ~ \` and backticks (the API writes them): a lex of
 * the body decides if they are real Markdown. `[` and `]` must be escaped.
 * The alternatives cannot match the same text two ways (no backtracking blow-up).
 */
const SAVED_TAG_RUN =
	/^&lt;([A-Za-z/!?](?:\\[\\`*_[\]~]|\\(?![\\`*_[\]~])|&(?!lt;)|[^<>\n&\\[\]])*?)&gt;/;
/** Tiptap's own backslash escapes (`escapeMarkdownSyntax`), undone inside a tag run. */
const TIPTAP_ESCAPE = /\\([\\`*_[\]~])/g;
/** Every `&` except the start of the `&lt;` + tag-start form that SAVE writes. */
const AMP_EXCEPT_LT_OPENER = /&(?!lt;[A-Za-z/!?])/g;
const TAG_START = /^[A-Za-z/!?]/;
/**
 * A lone `&lt;`, then one word that starts with a letter. The word ends at a
 * space, a `<`, a second `&lt;`, or an unescaped `* _ ~ [` or backtick (SAVE
 * escapes those in plain text, so a raw one is real Markdown, for example bold).
 */
const LONE_OPENER_WORD =
	/^&lt;([A-Za-z](?:\\[\\`*_[\]~]|\\(?![\\`*_[\]~])|(?!&lt;)[^\s<\\*_~`[])*)/;
/** `<` followed by a character that can start a tag, comment, PI or autolink. */
const HTML_OPENER = /<(?=[A-Za-z/!?])/g;

/** Escape every `&`, so Tiptap's decode returns the text unchanged. */
function protectAll(source: string): string {
	return source.replace(/&/g, '&amp;');
}

/** True when any token (at any depth) is Markdown that formats or embeds. */
function hasRealMarkdown(tokens: Token[]): boolean {
	return tokens.some((token) => {
		if (['em', 'strong', 'del', 'codespan', 'image', 'html'].includes(token.type)) return true;
		if (token.type === 'link' && token.raw.startsWith('[')) return true;
		return 'tokens' in token && Array.isArray(token.tokens) && hasRealMarkdown(token.tokens);
	});
}

/**
 * Text for a saved tag run at the start of `src` (`&lt;b&gt;`), ready for
 * Tiptap's decode to give `<b>` (that decode also undoes the `&amp;` SAVE wrote
 * in the body); undefined when `src` does not start with one, or when its body
 * holds real Markdown (a legacy `&lt;b then *x* c&gt;`).
 */
export function savedTagRunText(src: string): { raw: string; text: string } | undefined {
	const match = SAVED_TAG_RUN.exec(src);
	if (!match) return undefined;
	// Lex the body as stored: `\*x\*` (a typed `*x*`) is an escape there, not emphasis.
	if (hasRealMarkdown(plainMarked.lexer(match[1]))) return undefined;
	const inner = match[1].replace(TIPTAP_ESCAPE, '$1');
	return { raw: match[0], text: `&lt;${inner}&gt;` };
}

/** Length of the bare URL or email that GFM links at the start of `word` (0 if none). */
function autolinkLength(word: string): number {
	if (!/^(?:https?:\/\/|www\.|[^\s@]+@)/i.test(word)) return 0;
	const first = plainMarked.lexer(word)[0];
	const inline = first && 'tokens' in first ? first.tokens?.[0] : undefined;
	if (inline?.type !== 'link' || inline.raw.startsWith('[')) return 0;
	return inline.raw.length;
}

/** Source length that holds the first `length` characters of `source` once escapes are undone. */
function sourceLengthFor(source: string, length: number): number {
	let used = 0;
	let kept = 0;
	while (kept < length && used < source.length) {
		used += /^\\[\\`*_[\]~]/.test(source.slice(used, used + 2)) ? 2 : 1;
		kept++;
	}
	return used;
}

/** The first escape boundary of `source` at or after `index`: never cut a `\\*` pair in two. */
function escapeBoundary(source: string, index: number): number {
	let at = 0;
	while (at < index && at < source.length) {
		at += /^\\[\\`*_[\]~]/.test(source.slice(at, at + 2)) ? 2 : 1;
	}
	return at;
}

/**
 * Text for a lone `&lt;` + URL or email at the start of `src` (typed
 * `<https://x.com` with no `>`). Marked would link the URL; this keeps exactly
 * the part that marked would link as plain text, and the rest of the source is
 * tokenized as usual. Undefined for anything else.
 */
export function loneOpenerLinkText(src: string): { raw: string; text: string } | undefined {
	const match = LONE_OPENER_WORD.exec(src);
	if (!match) return undefined;
	// Marked sees the escaped source, and an escape can change what it links
	// (`me@x.com\_` links `me@x.com`): check both forms, and take the longer.
	const word = match[1].replace(TIPTAP_ESCAPE, '$1');
	// Marked links `https://x.com\` in `https://x.com\*`: keep the whole escape in the token.
	const used = escapeBoundary(
		match[1],
		Math.max(sourceLengthFor(match[1], autolinkLength(word)), autolinkLength(match[1]))
	);
	if (used === 0) return undefined;
	const link = match[1].slice(0, used).replace(TIPTAP_ESCAPE, '$1');
	return { raw: `&lt;${match[1].slice(0, used)}`, text: protectFromEntityDecode(`&lt;${link}`) };
}

/**
 * Prepare a source text for Tiptap's single-pass entity decode so that the
 * decode returns the source, except `&lt;` + tag-start, which becomes `<`.
 * `following` is the source right after the text: marked ends a text token
 * before a `!` (a possible image), so `&lt;!--` arrives as `&lt;` + `!--`.
 */
export function protectFromEntityDecode(source: string, following = ''): string {
	const lookahead = TAG_START.test(following) ? following[0] : '';
	const protectedText = (source + lookahead).replace(AMP_EXCEPT_LT_OPENER, '&amp;');
	return lookahead ? protectedText.slice(0, -1) : protectedText;
}

/** Editor Marked instances whose LOAD half is switched off (save hook missing). */
const literalLoadDisabled = new WeakSet<object>();

/** Switch off the LOAD half of an instance from `createEditorMarked`. */
export function disableLiteralLoad(instance: object): void {
	literalLoadDisabled.add(instance);
}

/** Rewrite the text children of a link token (bare URL or `<...>` autolink). */
function protectLinkText(token: Tokens.Link | undefined): Tokens.Link | undefined {
	for (const child of token?.tokens ?? []) {
		if (child.type === 'text') child.text = protectAll(child.raw);
	}
	return token;
}

/**
 * A Marked instance for the editor only (never the global `marked` singleton,
 * which Tiptap would otherwise reconfigure with `setOptions`).
 *
 * Tiptap types the option as its bundled copy's `typeof marked` (marked 17),
 * which also carries static helpers. MarkdownManager only uses `Lexer`,
 * `defaults` and `setOptions`, which a `Marked` instance has, so the cast is
 * narrow; the real-editor tests cover the round-trip through this instance.
 */
export function createEditorMarked(): NonNullable<MarkdownExtensionOptions['marked']> {
	const instance = new Marked({ gfm: true, breaks: true });
	const active = (): boolean => !literalLoadDisabled.has(instance);
	instance.use({
		extensions: [
			{
				// A saved `&lt;...&gt;` tag run is one text token, so marked does not
				// split it (for example at a URL inside it) before Tiptap decodes it.
				name: 'literalTagRun',
				level: 'inline',
				start: (src: string): number | undefined => {
					const index = src.indexOf('&lt;');
					return index < 0 ? undefined : index;
				},
				tokenizer: (src: string): Tokens.Text | undefined => {
					const run = active() ? (savedTagRunText(src) ?? loneOpenerLinkText(src)) : undefined;
					return run ? { type: 'text', raw: run.raw, text: run.text } : undefined;
				}
			}
		],
		tokenizer: {
			// Rebuild from `raw`: marked already entity-escapes `text` when the
			// source holds a numeric reference, so escaping `text` again would
			// double-escape every `&` next to it.
			inlineText(this: Tokenizer, src: string): Tokens.Text | undefined {
				const token = Tokenizer.prototype.inlineText.call(this, src);
				if (token && active()) {
					token.text = protectFromEntityDecode(token.raw, src.slice(token.raw.length));
				}
				return token;
			},
			// Bare URLs and `<...>` autolinks build their text token directly.
			url(this: Tokenizer, src: string): Tokens.Link | undefined {
				const token = Tokenizer.prototype.url.call(this, src);
				return active() ? protectLinkText(token) : token;
			},
			autolink(this: Tokenizer, src: string): Tokens.Link | undefined {
				const token = Tokenizer.prototype.autolink.call(this, src);
				return active() ? protectLinkText(token) : token;
			}
		}
	});
	return instance as unknown as NonNullable<MarkdownExtensionOptions['marked']>;
}

/** The entity a legacy save wrote for `>`. */
const GT_ENTITY = '&gt;';

function isCodeText(node: JSONContent, codeTypes: Set<string>): boolean {
	return (node.marks ?? []).some((mark) => codeTypes.has(mark.type));
}

/**
 * One line of inline nodes. A text node that holds a `<` + tag-start without a
 * later `&gt;` opens a pair. The first literal `&gt;` in a LATER non-code text
 * node of the same line closes it and becomes `>` (one `&gt;` per opener).
 */
function closeLegacyGtInline(nodes: JSONContent[], codeTypes: Set<string>): void {
	let open = false;
	for (const node of nodes) {
		if (node.type === 'hardBreak') {
			open = false;
			continue;
		}
		if (node.type !== 'text' || typeof node.text !== 'string' || isCodeText(node, codeTypes)) {
			continue;
		}
		let from = 0;
		if (open) {
			const at = node.text.indexOf(GT_ENTITY);
			if (at >= 0) {
				node.text = `${node.text.slice(0, at)}>${node.text.slice(at + GT_ENTITY.length)}`;
				open = false;
				from = at + 1;
			}
		}
		let lastOpener = -1;
		for (const match of node.text.matchAll(HTML_OPENER)) lastOpener = match.index;
		if (lastOpener >= from) {
			// A `>` or `&gt;` after the opener in the same node already closes it.
			const rest = node.text.slice(lastOpener);
			open = !rest.includes('>') && !rest.includes(GT_ENTITY);
		}
	}
}

/** Apply `closeLegacyGtInline` to every textblock of a parsed document. */
export function closeLegacyGt(node: JSONContent, codeTypes: Set<string>): JSONContent {
	if (node.type != null && codeTypes.has(node.type)) return node;
	const children = node.content;
	if (!children) return node;
	if (children.some((child) => child.type === 'text')) closeLegacyGtInline(children, codeTypes);
	for (const child of children) closeLegacyGt(child, codeTypes);
	return node;
}
