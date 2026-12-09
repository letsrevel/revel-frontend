// src/lib/components/forms/editor/markdown-literal.ts
/**
 * Make the Tiptap Markdown round-trip literal for `&`, `<` and `>` (#1421).
 *
 * Out of the box, @tiptap/markdown decodes HTML entities in text on load
 * (`&amp;` -> `&`) and encodes them again on save (`&` -> `&amp;`,
 * `<` -> `&lt;`, `>` -> `&gt;`). The backend stores Markdown as typed, so the
 * editor itself put `&amp;` into every description saved from the web UI.
 * Neither step has a config option, so this module:
 *
 * - SAVE: wraps the manager's text encoder. `&` and `>` stay raw, and so does a
 *   `<` that cannot open HTML (`<3`, `a < b`). A `<` that could open HTML (next
 *   character is a letter, `/`, `!` or `?`: a tag, comment, processing
 *   instruction or autolink) is saved as `&lt;`. A tag-shaped run `<...>` on
 *   one line is saved as `&lt;...&gt;`, as before #1421 (a raw `>` there would
 *   end up inside a bare-URL link: `<https://x>`). In its body, an `&` that
 *   would start an entity Tiptap decodes (`&amp;`, `&lt;`, `&gt;`, `&quot;`,
 *   numeric) is saved as `&amp;`; any other `&` stays raw. So inside a run a
 *   typed `&copy;` renders as ©, but a typed `&quot;` or `&#169;` renders as
 *   written (accepted: typed entity text, #1421). A line-start `>` is saved as `\>` (it
 *   would open a blockquote). Entities and not `\<`: the backend sanitizer
 *   (nh3) does not know Markdown escapes and strips `\<word>` as a tag, and the
 *   backend's Python-Markdown renderers do not treat `\<` as an escape. A
 *   paragraph whose only text is `&nbsp;`, whitespace and hard breaks gets
 *   `\&nbsp;`, because Tiptap drops a paragraph whose Markdown is only
 *   `&nbsp;` as empty (Python-Markdown shows that backslash; accepted).
 * - LOAD: gives the editor its own `Marked` instance whose text tokenizers
 *   pre-escape every `&` except the two forms SAVE writes: a `&lt;...&gt;`
 *   tag run (one inline token, so a URL inside it is not linked; Tiptap
 *   decodes its body, which undoes the `&amp;` SAVE wrote) and a lone `&lt;` +
 *   tag-start. Tiptap's
 *   single-pass entity decode then gives back the source text with only those
 *   forms decoded. So `&amp;` written in the source stays `&amp;` in the
 *   editor, and a stored `&lt;b` (typed as an entity) loads as `<b`. Link text
 *   keeps every `&` as written.
 *
 * The two halves only work together. The save hook replaces a private
 * MarkdownManager method: if a Tiptap upgrade renames it,
 * `installLiteralTextEncoder` throws in dev and test; in production it logs,
 * and `LiteralMarkdown` turns the load half off too, so the editor falls back
 * to Tiptap's own (entity-encoding) round-trip instead of mixing the two.
 */
import { Marked, Tokenizer, type Tokens } from 'marked';
import { Markdown, type MarkdownExtensionOptions } from '@tiptap/markdown';

/** The MarkdownManager members this module depends on (private in Tiptap's types). */
interface MarkdownManagerInternals {
	codeTypes: Set<string>;
	encodeTextForMarkdown: (text: string, node: TextNodeLike, parentNode?: ParentNodeLike) => string;
	escapeMarkdownSyntax: (text: string) => string;
}

interface TextNodeLike {
	marks?: Array<string | { type: string }>;
}

interface ParentNodeLike {
	type?: string;
	content?: Array<{ type?: string; text?: string }>;
}

/** `<` followed by a character that can start a tag, comment, PI or autolink. */
const HTML_OPENER = /<(?=[A-Za-z/!?])/g;
/** An `&` that starts an entity Tiptap's decode turns into a character. */
const DECODED_ENTITY_AMP = /&(?=(?:amp|lt|gt|quot|#\d{1,7}|#[xX][0-9a-fA-F]{1,6});)/g;
/** A tag-shaped run on one line: `<` + tag-start ... first `>`. */
const TAG_RUN = /<([A-Za-z/!?][^<>\n]*)>/g;
/**
 * The saved form of a tag run, at the start of the source. SAVE never leaves a
 * raw `&lt;` or `&gt;` in a run body (it writes `&amp;lt;`), so excluding
 * `&lt;` still matches every run SAVE writes, and it makes a scan for an
 * opener with no closer stop at the next opener instead of rescanning the
 * rest of a long line for every opener on it (linear, not quadratic).
 * Markdown syntax characters only appear backslash-escaped inside a run (SAVE
 * runs Tiptap's `escapeMarkdownSyntax` first), so an unescaped `*`, `_`, `[`,
 * `]`, `` ` ``, `~` or `\` means real Markdown between a legacy `&lt;` and
 * `&gt;`: no run.
 */
const SAVED_TAG_RUN = /^&lt;([A-Za-z/!?](?:\\[\\`*_[\]~]|&(?!lt;)|[^<>\n&\\`*_[\]~])*?)&gt;/;
/** Tiptap's own backslash escapes (`escapeMarkdownSyntax`), undone inside a tag run. */
const TIPTAP_ESCAPE = /\\([\\`*_[\]~])/g;
/** Only `&nbsp;` and whitespace: Tiptap would serialize the paragraph as empty. */
const ONLY_NBSP = /^(?:\s*&nbsp;)+\s*$/;
const NBSP_OR_SPACE = /^(?:\s|&nbsp;)*$/;

/**
 * True when a paragraph holds only `&nbsp;`, whitespace and hard breaks: Tiptap
 * would drop its Markdown as empty unless the `&nbsp;` are escaped.
 */
export function isNbspOnlyParagraph(parentNode: ParentNodeLike | undefined): boolean {
	const children = parentNode?.content ?? [];
	return (
		children.some((child) => child.type === 'text' && ONLY_NBSP.test(child.text ?? '')) &&
		children.every(
			(child) =>
				child.type === 'hardBreak' ||
				(child.type === 'text' && NBSP_OR_SPACE.test(child.text ?? ''))
		)
	);
}
/** Every `&` except the start of the `&lt;` + tag-start form that SAVE writes. */
const AMP_EXCEPT_LT_OPENER = /&(?!lt;[A-Za-z/!?])/g;
const TAG_START = /^[A-Za-z/!?]/;
/** `>` at the start of a line (after optional indentation) opens a blockquote. */
const LINE_START_GT = /(^|\n)([ \t]*)>/g;

/**
 * Escape plain (non-code) text for Markdown while keeping `&`, `>` and a
 * harmless `<` literal. `escapeMarkdownSyntax` is Tiptap's own backslash
 * escaper for `\ ` * _ [ ] ~`.
 */
export function escapeLiteralText(
	text: string,
	escapeMarkdownSyntax: (t: string) => string,
	nbspOnlyParagraph = false
): string {
	if (nbspOnlyParagraph && ONLY_NBSP.test(text)) return text.replace(/&nbsp;/g, '\\&nbsp;');
	return escapeMarkdownSyntax(text)
		.replace(
			TAG_RUN,
			(_run, body: string) => `&lt;${body.replace(DECODED_ENTITY_AMP, '&amp;')}&gt;`
		)
		.replace(HTML_OPENER, '&lt;')
		.replace(LINE_START_GT, '$1$2\\>');
}

/** Escape every `&`, so Tiptap's decode returns the text unchanged. */
function protectAll(source: string): string {
	return source.replace(/&/g, '&amp;');
}

/**
 * Text for a saved tag run at the start of `src` (`&lt;b&gt;`), ready for
 * Tiptap's decode to give `<b>` (that decode also undoes the `&amp;` SAVE wrote
 * in the body); undefined when `src` does not start with one.
 */
export function savedTagRunText(src: string): { raw: string; text: string } | undefined {
	const match = SAVED_TAG_RUN.exec(src);
	if (!match) return undefined;
	const inner = match[1].replace(TIPTAP_ESCAPE, '$1');
	return { raw: match[0], text: `&lt;${inner}&gt;` };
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
		m.codeTypes instanceof Set
	);
}

const SHAPE_ERROR =
	'[markdown-literal] @tiptap/markdown MarkdownManager no longer has encodeTextForMarkdown/' +
	'escapeMarkdownSyntax/codeTypes; the literal "&" round-trip (#1421) cannot be installed.';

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
	manager.encodeTextForMarkdown = (text, node, parentNode) =>
		isInsideCode(codeTypes, node, parentNode)
			? text
			: escapeLiteralText(text, escapeMarkdownSyntax, isNbspOnlyParagraph(parentNode));
	return true;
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
					const run = active() ? savedTagRunText(src) : undefined;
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

/** The Tiptap Markdown extension with the literal round-trip installed. */
export const LiteralMarkdown = Markdown.extend({
	onBeforeCreate(event) {
		this.parent?.(event);
		if (!installLiteralTextEncoder(this.editor.markdown) && this.options.marked) {
			disableLiteralLoad(this.options.marked);
		}
	}
});
