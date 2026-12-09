// src/lib/seo/text.test.ts
import { describe, it, expect } from 'vitest';
import { stripHtml, stripMarkup, truncate } from './text';

describe('truncate', () => {
	it('returns short strings unchanged and ellipsizes overflow', () => {
		expect(truncate('short', 10)).toBe('short');
		expect(truncate('a'.repeat(20), 10)).toBe('a'.repeat(7) + '...');
		expect(truncate('', 10)).toBe('');
	});
});

describe('stripHtml', () => {
	it('strips tags and collapses whitespace', () => {
		expect(stripHtml('<p>Hello&nbsp;<b>world</b></p>\n<p>again</p>')).toBe('Hello world again');
		expect(stripHtml(null)).toBe('');
	});

	it('decodes entities after stripping tags', () => {
		expect(stripHtml('Tom &amp; Jerry &mdash; fun')).toBe('Tom & Jerry \u2014 fun');
		expect(stripHtml('a &bogus; b')).toBe('a &bogus; b');
		expect(stripHtml('<p>a &lt;b&gt; c</p>')).toBe('a <b> c');
		expect(stripMarkup('**Rock &amp; Roll**')).toBe('Rock & Roll');
	});
});

describe('stripMarkup', () => {
	it('strips markdown headings, emphasis and lists (event descriptions are markdown)', () => {
		// Shape of real event descriptions that previously leaked "# … ## *…* **…**"
		// into meta descriptions.
		const md = [
			'# RIGGOROS - Love Rope - Köln',
			'## *Ein Fesseltreff für Einsteigys bis Alteingeseilte*',
			'Wir treffen uns **jeden Monat** zum Fesseln.',
			'- Anfänger willkommen',
			'- [Anmeldung](https://example.com)'
		].join('\n');
		expect(stripMarkup(md)).toBe(
			'RIGGOROS - Love Rope - Köln Ein Fesseltreff für Einsteigys bis Alteingeseilte ' +
				'Wir treffen uns jeden Monat zum Fesseln. Anfänger willkommen Anmeldung'
		);
	});

	it('also strips embedded HTML and handles empty input', () => {
		expect(stripMarkup('**bold** and <em>html</em>')).toBe('bold and html');
		expect(stripMarkup(null)).toBe('');
		expect(stripMarkup(undefined)).toBe('');
	});
});

describe('stripMarkup: regression (#1412)', () => {
	it('keeps angle brackets that are not tags', () => {
		expect(stripMarkup('a < b > c')).toBe('a < b > c');
		expect(stripMarkup('Ages 3 < x, entry > 10€')).toBe('Ages 3 < x, entry > 10€');
	});

	it('removes backslash escapes', () => {
		expect(stripMarkup('\\*x\\* \\_y\\_')).toBe('*x* _y_');
		expect(stripMarkup('\\> quoted')).toBe('> quoted');
	});

	it('needs line structure: headings are only stripped at line starts', () => {
		expect(stripMarkup('# Title\nBody')).toBe('Title Body');
	});
});

describe('stripHtml: regression (#1412)', () => {
	it('leaves text that only looks like a tag unchanged', () => {
		expect(stripHtml('a < b > c')).toBe('a < b > c');
	});

	it('removes HTML comments and real tags', () => {
		expect(stripHtml('a<!-- c -->b<b>x</b>')).toBe('abx');
	});
});
