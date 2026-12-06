import { describe, it, expect } from 'vitest';
import { extractMapEmbedUrl, isValidMapEmbedInput } from './maps';

describe('isValidMapEmbedInput', () => {
	it.each([null, undefined, '', '   '])('accepts an empty value (%j)', (v) => {
		expect(isValidMapEmbedInput(v)).toBe(true);
	});

	it('accepts an https URL from an allowed provider', () => {
		expect(isValidMapEmbedInput('https://www.google.com/maps/embed?pb=abc')).toBe(true);
	});

	it('accepts a pasted iframe from an allowed provider', () => {
		expect(
			isValidMapEmbedInput(
				'<iframe src="https://www.openstreetmap.org/export/embed.html"></iframe>'
			)
		).toBe(true);
	});

	it.each([
		'not a url',
		'http://www.google.com/maps/embed',
		'https://evil.example.com/map',
		'javascript:alert(1)',
		'<iframe src="https://evil.example.com/x"></iframe>',
		'<iframe></iframe>'
	])('rejects %s', (v) => {
		expect(isValidMapEmbedInput(v)).toBe(false);
	});
});

describe('extractMapEmbedUrl scheme case (#1367 review)', () => {
	it('accepts an uppercase HTTPS scheme and lowercases it', () => {
		expect(extractMapEmbedUrl('HTTPS://www.google.com/maps/embed?pb=abc')).toBe(
			'https://www.google.com/maps/embed?pb=abc'
		);
	});
});

describe('extractMapEmbedUrl uppercase iframe attribute (#1367)', () => {
	it('accepts an uppercase SRC attribute', () => {
		expect(
			extractMapEmbedUrl('<iframe SRC="https://www.google.com/maps/embed?pb=abc"></iframe>')
		).not.toBeNull();
	});
});
