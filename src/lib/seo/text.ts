import { decodeHtmlEntities, markdownToPlainText } from '$lib/utils/plain-text';

/**
 * Text processing utilities for SEO — stripping markup for plain-text descriptions.
 */

/** Truncate a string to `max` characters, ellipsizing when it overflows. */
export function truncate(s: string, max: number): string {
	if (!s) return '';
	if (s.length <= max) return s;
	return s.slice(0, max - 3) + '...';
}

/**
 * Strip HTML tags and comments, then collapse whitespace, for plain-text descriptions.
 * Only real tags are removed: text such as `a < b > c` is kept.
 */
export function stripHtml(html: string | null | undefined): string {
	if (!html) return '';
	// Tags first, entities after: a decoded `&lt;b&gt;` must stay literal text.
	return decodeHtmlEntities(html.replace(/<\/?[a-z][^>]*>|<!--[\s\S]*?-->/gi, ''))
		.replace(/\s+/g, ' ')
		.trim();
}

/**
 * Plain text for a Markdown (and possibly HTML) description, for meta tags and
 * structured data. Delegates to `markdownToPlainText`, the single owner of
 * Markdown-to-plain-text conversion.
 */
export function stripMarkup(s: string | null | undefined): string {
	return markdownToPlainText(s);
}
