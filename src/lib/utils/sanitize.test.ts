import DOMPurify from 'isomorphic-dompurify';
import { describe, expect, it } from 'vitest';
import { sanitizeHtml } from './sanitize';

function parse(html: string): HTMLElement {
	const doc = new DOMParser().parseFromString(`<div>${html}</div>`, 'text/html');
	const root = doc.body.firstElementChild;
	if (!(root instanceof HTMLElement)) throw new Error('no root element');
	return root;
}

describe('sanitizeHtml class attribute', () => {
	it('strips class utilities from a code element that wraps a link', () => {
		const out = parse(
			sanitizeHtml('<code class="fixed inset-0 z-50"><a href="https://x">x</a></code>')
		);
		const code = out.querySelector('code');
		expect(code).not.toBeNull();
		expect(code?.hasAttribute('class')).toBe(false);
	});

	it('strips class from a paragraph', () => {
		const out = parse(sanitizeHtml('<p class="fixed">x</p>'));
		expect(out.querySelector('p')?.hasAttribute('class')).toBe(false);
	});

	it('strips class from a link', () => {
		const out = parse(sanitizeHtml('<a class="fixed" href="/a">x</a>'));
		const link = out.querySelector('a');
		expect(link?.hasAttribute('class')).toBe(false);
		expect(link?.getAttribute('href')).toBe('/a');
	});

	it('keeps a language-* class on a code element', () => {
		const out = parse(sanitizeHtml('<code class="language-ts">const a = 1;</code>'));
		expect(out.querySelector('code')?.getAttribute('class')).toBe('language-ts');
	});

	it('strips the whole class value when it mixes a language-* class with a utility', () => {
		const out = parse(sanitizeHtml('<code class="language-ts fixed">const a = 1;</code>'));
		expect(out.querySelector('code')?.hasAttribute('class')).toBe(false);
	});

	it('leaves DOMPurify default behaviour intact after the call (hook removed)', () => {
		sanitizeHtml('<p class="a">x</p>');
		const out = DOMPurify.sanitize('<p class="a">x</p>');
		expect(out).toContain('class="a"');
	});
});

describe('sanitizeHtml linksInNewTab', () => {
	const options = { linksInNewTab: true };

	it('sets target and rel on every link, raw HTML included', () => {
		const out = parse(
			sanitizeHtml('<p><a href="/a">a</a> <a href="https://example.com">b</a></p>', options)
		);
		const links = [...out.querySelectorAll('a')];
		expect(links).toHaveLength(2);
		for (const link of links) {
			expect(link.getAttribute('target')).toBe('_blank');
			expect(link.getAttribute('rel')).toBe('noopener noreferrer');
		}
	});

	it('overwrites a target and rel that the author wrote', () => {
		const out = parse(sanitizeHtml('<a href="/a" target="_top" rel="opener">a</a>', options));
		const link = out.querySelector('a');
		expect(link?.getAttribute('target')).toBe('_blank');
		expect(link?.getAttribute('rel')).toBe('noopener noreferrer');
	});

	it('leaves an anchor without href and the text alone', () => {
		const out = parse(sanitizeHtml('<a>x</a> <code>&lt;a href="/a"&gt;</code>', options));
		expect(out.querySelector('a')?.hasAttribute('target')).toBe(false);
		expect(out.querySelector('code')?.textContent).toBe('<a href="/a">');
	});

	it('is off by default, also after a call that had it on', () => {
		sanitizeHtml('<a href="/a">a</a>', options);
		expect(sanitizeHtml('<a href="/a">a</a>')).toBe('<a href="/a">a</a>');
	});
});
