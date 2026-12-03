import { describe, expect, it } from 'vitest';
import { getPronounSuggestions } from './pronouns';

describe('pronoun suggestions', () => {
	it('returns locale-specific lists', () => {
		expect(getPronounSuggestions('en')).toContain('she/her');
		expect(getPronounSuggestions('de')).toEqual(['sie/ihr', 'er/ihm', 'they/them']);
		expect(getPronounSuggestions('fr')).toContain('iel');
	});

	it('falls back to English for unknown locales', () => {
		expect(getPronounSuggestions('xx')).toEqual(getPronounSuggestions('en'));
	});
});
