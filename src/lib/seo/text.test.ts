// src/lib/seo/text.test.ts
import { describe, it, expect } from 'vitest';
import { stripMarkup, truncate } from './text';

describe('truncate', () => {
	it('returns short strings unchanged and ellipsizes overflow', () => {
		expect(truncate('short', 10)).toBe('short');
		expect(truncate('a'.repeat(20), 10)).toBe('a'.repeat(7) + '...');
		expect(truncate('', 10)).toBe('');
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
