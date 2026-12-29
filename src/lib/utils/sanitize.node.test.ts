// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { sanitizeHtml } from './sanitize';

// The server render has no browser DOM: isomorphic-dompurify brings its own.
describe('sanitizeHtml linksInNewTab on the server', () => {
	it('runs without a window and gives the same result as the browser', () => {
		expect(typeof window).toBe('undefined');
		expect(
			sanitizeHtml('<a href="/a" target="_top">a</a><script>x()</script>', {
				linksInNewTab: true
			})
		).toBe('<a href="/a" target="_blank" rel="noopener noreferrer">a</a>');
		expect(sanitizeHtml('<a href="/a">a</a>')).toBe('<a href="/a">a</a>');
	});
});
