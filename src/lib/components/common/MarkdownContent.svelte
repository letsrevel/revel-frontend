<script lang="ts" module>
	import { Marked } from 'marked';

	// Scoped parser instance (not the global `marked` singleton) so the
	// heading demotion below can't leak into other markdown consumers.
	const markdownParser = new Marked({
		breaks: true, // Convert \n to <br>
		gfm: true, // GitHub Flavored Markdown
		// Demote headings one level (h1→h2, …, capped at h6): the page itself
		// owns the single <h1>, so user-authored "# Heading" markdown must not
		// introduce additional h1s (WCAG heading structure, #596).
		walkTokens: (token) => {
			if (token.type === 'heading') {
				token.depth = Math.min(token.depth + 1, 6);
			}
		}
	});
</script>

<script lang="ts">
	import * as m from '$lib/paraglide/messages.js';
	import { cn } from '$lib/utils/cn';
	import { sanitizeHtml } from '$lib/utils/sanitize';

	/**
	 * Props interface for MarkdownContent component
	 * Renders sanitized markdown content from the backend as HTML
	 */
	interface Props {
		/**
		 * Markdown content to render (sanitized by backend)
		 */
		content: string | null | undefined;
		/**
		 * Optional CSS classes to customize styling
		 */
		class?: string;
		/**
		 * ARIA label for the content region (for screen readers). Not used when
		 * `inline`: inline text is not a region (it often sits inside a <label>).
		 */
		ariaLabel?: string;
		/**
		 * Whether to render inline (no block elements like <p>)
		 */
		inline?: boolean;
		/**
		 * Whether every link opens in a new tab (e.g. inside a form that the
		 * reader must not leave)
		 */
		linksInNewTab?: boolean;
	}

	const {
		content,
		class: className,
		ariaLabel,
		inline = false,
		linksInNewTab = false
	}: Props = $props();

	/**
	 * Determine if we have valid content to display
	 */
	const hasContent = $derived(!!content && content.trim().length > 0);

	/**
	 * Parse markdown to HTML
	 */
	const renderedHtml = $derived.by(() => {
		if (!hasContent || !content) return '';
		try {
			const raw = inline ? markdownParser.parseInline(content) : markdownParser.parse(content);
			return sanitizeHtml(typeof raw === 'string' ? raw : String(raw), { linksInNewTab });
		} catch {
			// If parsing fails, return the raw content escaped
			return content.replace(/</g, '&lt;').replace(/>/g, '&gt;');
		}
	});
</script>

{#if hasContent}
	<!-- A block box is a named, focusable region so a wide table can be scrolled
	     by keyboard. Inline text (question labels) has nothing to scroll and must
	     not be a named region: inside a <label> its name would replace the text
	     in the field's accessible name. -->
	{#if inline}
		<div class={cn('markdown-content prose prose-sm max-w-none dark:prose-invert', className)}>
			<!-- eslint-disable-next-line svelte/no-at-html-tags -- content is sanitized via sanitizeHtml (DOMPurify allowlist) before rendering -->
			{@html renderedHtml}
		</div>
	{:else}
		<div
			class={cn('markdown-content prose prose-sm max-w-none dark:prose-invert', className)}
			role="region"
			aria-label={ariaLabel ?? m['markdown.regionLabel']()}
			tabindex="0"
		>
			<!-- eslint-disable-next-line svelte/no-at-html-tags -- content is sanitized via sanitizeHtml (DOMPurify allowlist) before rendering -->
			{@html renderedHtml}
		</div>
	{/if}
{/if}

<style>
	/* Clips any content that tries to escape the box. Wide content (a table)
	   scrolls inside the box instead of being cut off; the table keeps its
	   own display, so screen readers still read it as a table. */
	.markdown-content {
		contain: paint;
		overflow-x: auto;
	}

	/* Make links clearly visible and distinct from regular text */
	.markdown-content :global(a) {
		color: hsl(var(--primary));
		text-decoration: underline;
		text-underline-offset: 3px;
		font-weight: 500;
	}

	/* No opacity here: it takes the link below the 4.5:1 contrast of WCAG AA. */
	.markdown-content :global(a:hover) {
		text-decoration-thickness: 2px;
	}
</style>
