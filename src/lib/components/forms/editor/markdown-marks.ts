// src/lib/components/forms/editor/markdown-marks.ts
/**
 * Keep bold and italic round-trip safe when the delimiters cannot work (#1423).
 *
 * @tiptap/markdown writes bold as `**x**`, italic as `*x*` (and strike as `~~x~~`)
 * and never checks the CommonMark flanking rules. An opening delimiter must be
 * left-flanking and a closing delimiter must be right-flanking, or a parser
 * shows the delimiters as plain text. Examples that were saved wrong:
 * `**<**b>` (bold "<" then "b>"), `**x.**y` and `a*.x*`.
 *
 * SAVE: this module finds each span whose delimiters fail the rules, and writes
 * that span as HTML (`<strong>`, `<em>`) instead. A span that passes keeps its
 * Markdown delimiters, so existing content saves byte for byte as before.
 * Known limits (the delimiters stay, so the format can still be lost on reload):
 * - Strike is not handled. The backend sanitizer (nh3) allows `s` but not `del`,
 *   and the frontend sanitizer (DOMPurify) allows `del` but not `s`. No one tag
 *   survives both, so strike keeps `~~` even when it cannot close.
 * - A bold or italic span that holds another mark (link, code, strike) keeps its
 *   delimiters, because the content of an HTML tag is not read as Markdown.
 *   Bold and italic together (`<strong><em>`) are supported.
 * - Inside a flagged span, every `&` is written as `&amp;`, because the DOM parser decodes
 *   entities there. A typed tag-shaped run (`<x &>`) is left to the literal encoder, which
 *   already protects its body.
 * - A span whose encoded text holds a backslash escape (`\_`, `\*`, `\>` ...) keeps
 *   its delimiters. The DOM parser reads the text of an HTML tag as written, so
 *   the backslashes would show and grow on every save.
 * LOAD needs no change: Tiptap already reads these tags as marks.
 *
 * How it works: the manager's `renderNodesWithMarkBoundaries` is wrapped. Before
 * it runs, the failing spans get a private flag in the attributes of their mark
 * (on copies of the nodes, never on the editor document). The manager's
 * `getMarkOpening` and `getMarkClosing` are wrapped to write HTML for a flagged
 * mark. The wrappers use private members of the manager. If a Tiptap upgrade
 * renames them, `installMarkFlankingFallback` throws in dev and test, and logs
 * in production (the editor then keeps Tiptap's own output).
 *
 * The flanking check is a model of what the manager writes: it judges the text
 * AFTER the app's text encoder (`&lt;` ends in `;`, which is punctuation), it
 * counts the delimiters of other marks and link brackets as punctuation, and it
 * treats the start of the paragraph and a hard break as white space. Bold and
 * italic that open or close at the same place form one `*` run, as in CommonMark.
 */
import { Extension } from '@tiptap/core';

/** The MarkdownManager members this module depends on (private in Tiptap's types). */
interface MarkdownManagerInternals {
	encodeTextForMarkdown: (text: string, node: unknown, parentNode?: unknown) => string;
	renderNodesWithMarkBoundaries: (
		nodes: MarkNode[],
		parentNode?: unknown,
		separator?: string,
		level?: number
	) => string;
	getMarkOpening: (markType: string, mark: MarkLike, mode?: string, markText?: string) => string;
	getMarkClosing: (markType: string, mark: MarkLike, mode?: string, markText?: string) => string;
	extensionRanks: Map<string, number>;
}

interface MarkLike {
	type: string;
	attrs?: Record<string, unknown>;
}

interface MarkNode {
	type?: string;
	text?: string;
	marks?: MarkLike[];
	attrs?: Record<string, unknown>;
}

/** The private attribute that marks a span to write as HTML. Never saved or loaded. */
const FLAG = 'htmlFallback';

/** A backslash escape in encoded text: `\\` + an ASCII punctuation character. */
const ESCAPE = /\\[!-/:-@[-`{-~]/;

/**
 * A tag-shaped run (`<b &>`, which the literal encoder writes as `&lt;...&gt;` and
 * protects itself), or any other `&`. The DOM parser also decodes references with
 * no `;` (`&copy`, `&lt`), so every `&` outside a run is written as `&amp;`.
 */
const AMP_OUTSIDE_TAG_RUN = /(<[A-Za-z/!?][^<>\n]*>)|&/g;

/** Write every `&` outside a tag-shaped run as `&amp;`. */
function escapeAmpForDom(text: string): string {
	return text.replace(AMP_OUTSIDE_TAG_RUN, (match, run: string | undefined) => run ?? '&amp;');
}

/** HTML tags for the marks this module handles. */
const HTML_TAGS: Record<string, { open: string; close: string }> = {
	bold: { open: '<strong>', close: '</strong>' },
	italic: { open: '<em>', close: '</em>' }
};

type CharClass = 'ws' | 'punct' | 'other';

const classify = (ch: string | undefined): CharClass => {
	if (ch === undefined || ch === '') return 'ws';
	if (/\s/u.test(ch)) return 'ws';
	return /[\p{P}\p{S}]/u.test(ch) ? 'punct' : 'other';
};

/** CommonMark: not followed by white space, and (not followed by punctuation or preceded by either). */
const leftFlanking = (before: CharClass, after: CharClass): boolean =>
	after !== 'ws' && (after !== 'punct' || before !== 'other');

/** CommonMark: not preceded by white space, and (not preceded by punctuation or followed by either). */
const rightFlanking = (before: CharClass, after: CharClass): boolean =>
	before !== 'ws' && (before !== 'punct' || after !== 'other');

/** One mark over a run of consecutive text nodes. */
interface Run {
	key: string;
	type: string;
	start: number;
	end: number;
	html: boolean;
}

const lastChar = (s: string): string | undefined => Array.from(s).pop();
const firstChar = (s: string): string | undefined => Array.from(s)[0];

class SpanModel {
	/** Runs that start at a node index, and runs that end there. */
	private readonly startsAt = new Map<number, Run[]>();
	private readonly endsAt = new Map<number, Run[]>();
	readonly runs: Run[] = [];

	constructor(
		private readonly nodes: MarkNode[],
		private readonly texts: string[],
		private readonly ranks: Map<string, number>
	) {
		this.buildRuns();
	}

	private buildRuns(): void {
		const open = new Map<string, Run>();
		const close = (key: string, run: Run): void => {
			open.delete(key);
			this.runs.push(run);
		};
		this.nodes.forEach((node, i) => {
			const keys = new Set<string>();
			if (node.type === 'text') {
				for (const mark of node.marks ?? []) {
					const key = `${mark.type}${JSON.stringify(mark.attrs ?? {})}`;
					keys.add(key);
					const run = open.get(key);
					if (run) run.end = i;
					else open.set(key, { key, type: mark.type, start: i, end: i, html: false });
				}
			}
			for (const [key, run] of Array.from(open)) if (!keys.has(key)) close(key, run);
		});
		for (const [key, run] of Array.from(open)) close(key, run);
		for (const run of this.runs) {
			this.push(this.startsAt, run.start, run);
			this.push(this.endsAt, run.end, run);
		}
	}

	private push(map: Map<number, Run[]>, i: number, run: Run): void {
		const list = map.get(i) ?? [];
		list.push(run);
		map.set(i, list);
	}

	private rank(run: Run): number {
		return this.ranks.get(run.type) ?? Number.MAX_SAFE_INTEGER;
	}

	/**
	 * Runs that start at node i, innermost first. This copies Tiptap's
	 * `getMarksToOpenForSerialization`: marks that END at this node sit inside
	 * marks that CONTINUE, and each group is sorted by extension rank.
	 */
	private innerFirst(i: number): Run[] {
		const list = this.startsAt.get(i) ?? [];
		if (list.length <= 1) return list.slice();
		const byRankInnerFirst = (a: Run, b: Run): number =>
			this.rank(b) - this.rank(a) || a.type.localeCompare(b.type);
		const ending = list.filter((r) => r.end === i).sort(byRankInnerFirst);
		const continuing = list.filter((r) => r.end > i).sort(byRankInnerFirst);
		return [...ending, ...continuing];
	}

	/** Runs that open at node i, written outermost first (left to right). */
	private openers(i: number): Run[] {
		return this.innerFirst(i).reverse();
	}

	/**
	 * Runs that close at node i, written innermost first (left to right). Tiptap
	 * has two cases. When the node opens marks AND an earlier mark closes here,
	 * the marks it opens close first, then the earlier ones, last opened first.
	 * Otherwise it closes the marks of the node in REVERSE order of `node.marks`
	 * (not in the rank order it opens them in). The model does the same.
	 */
	private closers(i: number): Run[] {
		const ends = this.endsAt.get(i) ?? [];
		const earlier = ends.filter((r) => r.start < i);
		if (earlier.length > 0 && (this.startsAt.get(i) ?? []).length > 0) {
			earlier.sort(
				(a, b) =>
					b.start - a.start ||
					this.innerFirst(a.start).indexOf(a) - this.innerFirst(b.start).indexOf(b)
			);
			return [...this.innerFirst(i).filter((r) => r.end === i), ...earlier];
		}
		const out: Run[] = [];
		for (const mark of (this.nodes[i].marks ?? []).slice().reverse()) {
			const key = `${mark.type}${JSON.stringify(mark.attrs ?? {})}`;
			const run = ends.find((r) => r.key === key);
			if (run && !out.includes(run)) out.push(run);
		}
		return out;
	}

	/** A `*` delimiter that a parser reads as part of the same run as its neighbour. */
	private isStar(run: Run): boolean {
		return !run.html && (run.type === 'bold' || run.type === 'italic');
	}

	/** The text of a run with its edge white space removed (it is written outside the delimiters). */
	private spanText(run: Run): string {
		return this.texts.slice(run.start, run.end + 1).join('');
	}

	/** Class of the character before the delimiters that open at node i (outside them). */
	private before(i: number): CharClass {
		if (i === 0) return 'ws';
		const prev = this.nodes[i - 1];
		if (prev.type !== 'text') return prev.type === 'hardBreak' ? 'ws' : 'punct';
		const text = this.texts[i - 1];
		if (text === '') return 'punct';
		if (/\s$/u.test(text)) return 'ws';
		const closers = this.closers(i - 1);
		if (closers.length === 0) return classify(lastChar(text));
		// Delimiters of the previous node end here. A tail of `*` runs merges into ours.
		return closers.every((r) => this.isStar(r)) ? classify(lastChar(text)) : 'punct';
	}

	/** Class of the character after the delimiters that close at node i (outside them). */
	private after(i: number): CharClass {
		if (i === this.nodes.length - 1) return 'ws';
		const next = this.nodes[i + 1];
		if (next.type !== 'text') return next.type === 'hardBreak' ? 'ws' : 'punct';
		const text = this.texts[i + 1];
		if (text === '') return 'punct';
		if (/^\s/u.test(text)) return 'ws';
		const openers = this.openers(i + 1);
		if (openers.length === 0) return classify(firstChar(text));
		return openers.every((r) => this.isStar(r)) ? classify(firstChar(text)) : 'punct';
	}

	/** Group of adjacent runs that share one delimiter run with `run` at position p. */
	private group(list: Run[], p: number): [number, number] {
		let lo = p;
		let hi = p;
		while (lo > 0 && this.isStar(list[lo - 1])) lo -= 1;
		while (hi < list.length - 1 && this.isStar(list[hi + 1])) hi += 1;
		return [lo, hi];
	}

	/** True when the opening delimiter of `run` would not be left-flanking. */
	failsOpening(run: Run): boolean {
		const inner = this.spanText(run).trimStart();
		if (inner === '') return false;
		const list = this.openers(run.start);
		const p = list.indexOf(run);
		const [lo, hi] = this.group(list, p);
		const hasLead = this.spanText(run) !== inner;
		const before = lo > 0 ? 'punct' : hasLead ? 'ws' : this.before(run.start);
		const after = hi < list.length - 1 ? 'punct' : classify(firstChar(inner));
		return !leftFlanking(before, after);
	}

	/** True when the closing delimiter of `run` would not be right-flanking. */
	failsClosing(run: Run): boolean {
		const text = this.spanText(run);
		const inner = text.trimEnd();
		if (inner === '') return false;
		const list = this.closers(run.end);
		const p = list.indexOf(run);
		const [lo, hi] = this.group(list, p);
		const hasTrail = text !== inner;
		const before = lo > 0 ? 'punct' : classify(lastChar(inner));
		const after = hi < list.length - 1 ? 'punct' : hasTrail ? 'ws' : this.after(run.end);
		return !rightFlanking(before, after);
	}
}

/** True for the marks this module can write as HTML. */
const isHandled = (run: Run): boolean => run.type in HTML_TAGS;

/**
 * Copy `nodes` and flag the marks of every span that needs HTML delimiters.
 * Returns the original array when no span needs it.
 */
export function flagFailingSpans(
	nodes: MarkNode[],
	encode: (node: MarkNode) => string,
	ranks: Map<string, number>
): MarkNode[] {
	if (!nodes.some((n) => n.type === 'text' && n.marks?.some((m) => m.type in HTML_TAGS))) {
		return nodes;
	}
	const texts = nodes.map((n) => (n.type === 'text' ? encode(n) : ''));
	const model = new SpanModel(nodes, texts, ranks);
	// A span that holds any other mark (link, code, strike) keeps `**`/`*`: the
	// content of an HTML tag is not parsed as Markdown, so the inner mark would be lost.
	// A span whose encoded text holds a backslash escape also keeps its delimiters:
	// the DOM parser reads the text of an HTML tag as written, so each save would add backslashes.
	const candidates = model.runs.filter(
		(run) =>
			isHandled(run) &&
			nodes
				.slice(run.start, run.end + 1)
				.every(
					(n, k) =>
						(n.marks ?? []).every((m) => m.type in HTML_TAGS) && !ESCAPE.test(texts[run.start + k])
				)
	);
	// Turning one span into HTML ends a shared `*` run, so check again until stable.
	for (let pass = 0; pass < 6; pass += 1) {
		// Judge every span against the same state, then apply, so the order of the list does not matter.
		const failing = candidates.filter(
			(run) => !run.html && (model.failsOpening(run) || model.failsClosing(run))
		);
		if (failing.length === 0) break;
		for (const run of failing) run.html = true;
	}
	// Marks inside a flagged span must be HTML too: the content of an HTML tag is not read as Markdown.
	for (let grew = true; grew;) {
		grew = false;
		for (const run of candidates) {
			if (run.html || !candidates.some((o) => o.html && o.start <= run.start && run.end <= o.end)) {
				continue;
			}
			run.html = true;
			grew = true;
		}
	}
	const flagged = candidates.filter((r) => r.html);
	if (flagged.length === 0) return nodes;
	return nodes.map((node, i) => {
		if (node.type !== 'text' || !node.marks) return node;
		const marks = node.marks.map((mark) =>
			flagged.some((r) => r.type === mark.type && r.start <= i && i <= r.end)
				? { ...mark, attrs: { ...mark.attrs, [FLAG]: true } }
				: mark
		);
		return { ...node, marks };
	});
}

function hasInternals(manager: unknown): manager is MarkdownManagerInternals {
	if (typeof manager !== 'object' || manager === null) return false;
	const m = manager as Partial<MarkdownManagerInternals>;
	return (
		typeof m.encodeTextForMarkdown === 'function' &&
		typeof m.renderNodesWithMarkBoundaries === 'function' &&
		typeof m.getMarkOpening === 'function' &&
		typeof m.getMarkClosing === 'function' &&
		m.extensionRanks instanceof Map
	);
}

const SHAPE_ERROR =
	'[markdown-marks] @tiptap/markdown MarkdownManager no longer has renderNodesWithMarkBoundaries/' +
	'getMarkOpening/getMarkClosing/extensionRanks; the bold/italic flanking fallback (#1423) cannot be installed.';

/** True when the mark carries the private HTML flag. */
const isFlagged = (mark: MarkLike | undefined): boolean => mark?.attrs?.[FLAG] === true;

/**
 * Wrap the manager so that a bold or italic span whose delimiters
 * would not parse is written as HTML. Returns true when installed.
 */
export function installMarkFlankingFallback(manager: unknown): boolean {
	if (!hasInternals(manager)) {
		if (import.meta.env.DEV || import.meta.env.MODE === 'test') throw new Error(SHAPE_ERROR);
		console.error(SHAPE_ERROR);
		return false;
	}
	const render = manager.renderNodesWithMarkBoundaries.bind(manager);
	const encode = manager.encodeTextForMarkdown.bind(manager);
	// Inside an HTML tag the DOM parser decodes entities, so every `&` is written as `&amp;`.
	manager.encodeTextForMarkdown = (text, node, parentNode) =>
		(node as MarkNode)?.marks?.some(isFlagged)
			? encode(escapeAmpForDom(text), node, parentNode)
			: encode(text, node, parentNode);
	const opening = manager.getMarkOpening.bind(manager);
	const closing = manager.getMarkClosing.bind(manager);
	manager.renderNodesWithMarkBoundaries = (nodes, parentNode, separator, level) => {
		const flagged = flagFailingSpans(
			nodes,
			(node) => manager.encodeTextForMarkdown(node.text ?? '', node, parentNode),
			manager.extensionRanks
		);
		// The text encoder finds a node's place by identity in `parentNode.content`.
		const parent =
			flagged !== nodes && typeof parentNode === 'object' && parentNode !== null
				? { ...parentNode, content: flagged }
				: parentNode;
		return render(flagged, parent, separator, level);
	};
	manager.getMarkOpening = (markType, mark, mode, markText) =>
		mode !== 'html' && isFlagged(mark) && HTML_TAGS[markType]
			? HTML_TAGS[markType].open
			: opening(markType, mark, mode, markText);
	manager.getMarkClosing = (markType, mark, mode, markText) =>
		mode !== 'html' && isFlagged(mark) && HTML_TAGS[markType]
			? HTML_TAGS[markType].close
			: closing(markType, mark, mode, markText);
	return true;
}

/** Tiptap extension that installs the fallback. Add it after the Markdown extension. */
export const MarkdownMarkFallback = Extension.create({
	name: 'markdownMarkFallback',
	onBeforeCreate() {
		installMarkFlankingFallback(this.editor.markdown);
	}
});
