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
 *   instruction or autolink) is saved as `&lt;`, and a line-start `>` as `\>`
 *   (it would open a blockquote). `&lt;` and not `\<`: the backend sanitizer
 *   (nh3) does not know Markdown escapes and strips `\<word>` as a tag, and the
 *   backend's Python-Markdown renderers do not treat `\<` as an escape. A text
 *   that is exactly `&nbsp;` is saved as `\&nbsp;`, because Tiptap drops a
 *   paragraph whose Markdown is `&nbsp;` as empty.
 * - LOAD: gives the editor its own `Marked` instance whose text tokenizers
 *   pre-escape every `&` except the `&lt;` + tag-start form above. Tiptap's
 *   single-pass entity decode then gives back the source text, with only that
 *   form decoded to `<`. So `&amp;` written in the source stays `&amp;` in the
 *   editor, and a stored `&lt;b` (typed as an entity) loads as `<b`.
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
}

/** `<` followed by a character that can start a tag, comment, PI or autolink. */
const HTML_OPENER = /<(?=[A-Za-z/!?])/g;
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
	escapeMarkdownSyntax: (t: string) => string
): string {
	if (text === '&nbsp;') return '\\&nbsp;';
	return escapeMarkdownSyntax(text).replace(HTML_OPENER, '&lt;').replace(LINE_START_GT, '$1$2\\>');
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
			: escapeLiteralText(text, escapeMarkdownSyntax);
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
		if (child.type === 'text') child.text = protectFromEntityDecode(child.raw);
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
