import DOMPurify from 'isomorphic-dompurify';

/** Code-highlighting class emitted by marked, e.g. `language-ts`. */
const LANGUAGE_CLASS = /^language-[\w-]+$/;

/**
 * Keep `class` only on <code> elements whose whole value is a
 * `language-*` class. Other class utilities could position content
 * over the page, so every other class is dropped.
 */
function filterClassAttribute(
	node: Element,
	data: { attrName: string; attrValue: string; keepAttr: boolean }
): void {
	if (data.attrName !== 'class') return;
	const isCode = node.nodeName === 'CODE';
	if (!isCode || !LANGUAGE_CLASS.test(data.attrValue)) {
		data.keepAttr = false;
	}
}

/**
 * Make a link open in a new tab. Runs after the attributes are sanitized, so
 * it overwrites any `target` or `rel` that the author wrote.
 */
function openLinkInNewTab(node: Element): void {
	if (node.nodeName !== 'A' || !node.hasAttribute('href')) return;
	node.setAttribute('target', '_blank');
	node.setAttribute('rel', 'noopener noreferrer');
}

export interface SanitizeOptions {
	/** Every link opens in a new tab. Off by default. */
	linksInNewTab?: boolean;
}

/**
 * Sanitize HTML string to prevent XSS attacks.
 * Uses DOMPurify with a restrictive allowlist.
 */
export function sanitizeHtml(dirty: string, options: SanitizeOptions = {}): string {
	DOMPurify.addHook('uponSanitizeAttribute', filterClassAttribute);
	if (options.linksInNewTab) DOMPurify.addHook('afterSanitizeAttributes', openLinkInNewTab);
	try {
		return DOMPurify.sanitize(dirty, {
			ALLOWED_TAGS: [
				'b',
				'i',
				'em',
				'strong',
				'a',
				'p',
				'br',
				'ul',
				'ol',
				'li',
				'code',
				'pre',
				'blockquote',
				'h1',
				'h2',
				'h3',
				'h4',
				'h5',
				'h6',
				'hr',
				'del',
				'table',
				'thead',
				'tbody',
				'tr',
				'th',
				'td'
			],
			ALLOWED_ATTR: ['href', 'target', 'rel'],
			// Added so the uponSanitizeAttribute hook sees `class`; the hook decides.
			ADD_ATTR: ['class'],
			ALLOW_DATA_ATTR: false
		});
	} finally {
		DOMPurify.removeHook('uponSanitizeAttribute');
		if (options.linksInNewTab) DOMPurify.removeHook('afterSanitizeAttributes');
	}
}

/**
 * Escape HTML special characters to prevent injection.
 * Use this for inserting untrusted text into HTML contexts
 * (e.g., wrapping a user-provided name in <strong> tags).
 */
export function escapeHtml(text: string): string {
	return text
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;')
		.replace(/'/g, '&#x27;');
}
