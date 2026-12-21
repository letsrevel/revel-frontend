// src/lib/seo/text.test.ts
import { describe, it, expect } from 'vitest';
import { stripMarkup, truncate, placeTitle, eventTitleAndDescription } from './text';

describe('truncate', () => {
	it('returns short strings unchanged and ellipsizes overflow', () => {
		expect(truncate('short', 10)).toBe('short');
		expect(truncate('a'.repeat(20), 10)).toBe('a'.repeat(7) + '...');
		expect(truncate('', 10)).toBe('');
	});
	it('does not split an emoji at the cut', () => {
		expect(truncate('a'.repeat(6) + '🎉' + 'b'.repeat(9), 10)).toBe('a'.repeat(6) + '...');
	});
	it.each(['🇦🇹', '👍🏽', '👨‍👩‍👧'])('does not split the joined emoji %s', (emoji) => {
		// The cut falls inside the emoji, after its first code point.
		expect(truncate('a'.repeat(5) + emoji + 'b'.repeat(9), 10)).toBe('a'.repeat(5) + '...');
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

describe('placeTitle', () => {
	it('joins name, date, city and site', () => {
		expect(placeTitle('Cuddle Party', { date: 'Jun 2026', city: 'Vienna', site: 'Revel' })).toBe(
			'Cuddle Party · Jun 2026 · Vienna | Revel'
		);
	});
	it('drops the missing parts with their separators', () => {
		expect(placeTitle('Party', { date: 'Jun 2026', site: 'Revel' })).toBe(
			'Party · Jun 2026 | Revel'
		);
		expect(placeTitle('Party', { city: 'Vienna', site: 'Revel' })).toBe('Party · Vienna | Revel');
		expect(placeTitle('Party', { city: ' ', site: 'Revel' })).toBe('Party | Revel');
	});
	it('truncates only the name and keeps date, city and site', () => {
		const t = placeTitle('A very long event name '.repeat(5), {
			date: 'Jun 2026',
			city: 'Vienna',
			site: 'Revel'
		});
		expect(t.endsWith(' · Jun 2026 · Vienna | Revel')).toBe(true);
		expect(t.length).toBeLessThanOrEqual(65);
		expect(t).toContain('...');
	});
});

describe('eventTitleAndDescription', () => {
	const base = { name: 'Party', start: '2026-06-15T18:00:00Z', timezone: 'Europe/Vienna' };
	const o = { lang: 'en', site: 'Revel', description: '', fallback: 'Join Party' };
	it('adds date and city to the title and the fallback description', () => {
		expect(eventTitleAndDescription({ ...base, city: { name: 'Vienna' } }, o)).toEqual({
			title: 'Party · Jun 2026 · Vienna | Revel',
			description: 'Join Party · Jun 2026 · Vienna'
		});
	});
	it('keeps a real description untouched and omits a missing city', () => {
		expect(eventTitleAndDescription(base, { ...o, description: 'Real text' })).toEqual({
			title: 'Party · Jun 2026 | Revel',
			description: 'Real text'
		});
	});
	it('prefers the venue city over the event city, like the event page', () => {
		const venue = { city: { name: 'Graz' } };
		expect(eventTitleAndDescription({ ...base, city: { name: 'Vienna' }, venue }, o).title).toBe(
			'Party · Jun 2026 · Graz | Revel'
		);
		expect(eventTitleAndDescription({ ...base, venue }, o).title).toBe(
			'Party · Jun 2026 · Graz | Revel'
		);
	});
	it('uses the event city when the venue has none', () => {
		const event = { ...base, city: { name: 'Vienna' }, venue: { city: null } };
		expect(eventTitleAndDescription(event, o).title).toBe('Party · Jun 2026 · Vienna | Revel');
	});
});
