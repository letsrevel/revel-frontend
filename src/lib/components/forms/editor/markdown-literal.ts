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
 * - LOAD: gives the editor its own `Marked` instance whose inline-text
 *   tokenizer pre-escapes `&`. Tiptap's single-pass entity decode then gives
 *   back the source text exactly, so `&amp;` written in the source stays
 *   `&amp;` in the editor.
 * - SAVE: wraps the manager's text encoder. `&` stays raw. `<` is
 *   backslash-escaped only where it could open HTML (a tag, closing tag,
 *   comment, processing instruction or autolink); `>` only at the start of a
 *   line, where it would open a blockquote. A backslash escape renders as the
 *   literal character, so typed HTML is never saved as raw HTML.
 *
 * The save hook replaces a private MarkdownManager method. If a Tiptap upgrade
 * renames it, `installLiteralTextEncoder` throws in dev and test instead of
 * silently falling back to entity encoding.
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
/** `>` at the start of a line (after optional indentation) opens a blockquote. */
const LINE_START_GT = /(^|\n)([ \t]*)>/g;

/**
 * Escape plain (non-code) text for Markdown while keeping `&` and `<` literal.
 * `escapeMarkdownSyntax` is Tiptap's own backslash escaper for `\ ` * _ [ ] ~`.
 */
export function escapeLiteralText(
	text: string,
	escapeMarkdownSyntax: (t: string) => string
): string {
	return escapeMarkdownSyntax(text).replace(HTML_OPENER, '\\<').replace(LINE_START_GT, '$1$2\\>');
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
 * Replace the manager's text encoder with the literal one.
 * Throws in dev and test when the manager shape changed; in production it logs
 * and leaves Tiptap's default encoder in place so the editor still works.
 */
export function installLiteralTextEncoder(manager: unknown): void {
	if (!hasInternals(manager)) {
		if (import.meta.env.DEV || import.meta.env.MODE === 'test') throw new Error(SHAPE_ERROR);
		console.error(SHAPE_ERROR);
		return;
	}
	const escapeMarkdownSyntax = manager.escapeMarkdownSyntax.bind(manager);
	const codeTypes = manager.codeTypes;
	manager.encodeTextForMarkdown = (text, node, parentNode) =>
		isInsideCode(codeTypes, node, parentNode)
			? text
			: escapeLiteralText(text, escapeMarkdownSyntax);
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
	instance.use({
		tokenizer: {
			inlineText(this: Tokenizer, src: string): Tokens.Text | undefined {
				const token = Tokenizer.prototype.inlineText.call(this, src);
				// Tiptap decodes entities in every text token in one pass. Escaping
				// `&` first makes that decode return the source text unchanged.
				if (token) token.text = token.text.replace(/&/g, '&amp;');
				return token;
			}
		}
	});
	return instance as unknown as NonNullable<MarkdownExtensionOptions['marked']>;
}

/** The Tiptap Markdown extension with the literal round-trip installed. */
export const LiteralMarkdown = Markdown.extend({
	onBeforeCreate(event) {
		this.parent?.(event);
		installLiteralTextEncoder(this.editor.markdown);
	}
});
