/** The API's limit for the pronouns. */
export const PRONOUNS_MAX_LENGTH = 100;

/**
 * Pronoun suggestions for the pronouns field, per UI language.
 *
 * These are suggestions only: the field always lets the user type any value,
 * and the backend accepts free text. German keeps the English neo-pronoun "they/them".
 */
const PRONOUN_SUGGESTIONS: Record<string, readonly string[]> = {
	en: ['she/her', 'he/him', 'they/them', 'she/they', 'he/they'],
	de: ['sie/ihr', 'er/ihm', 'they/them'],
	es: ['ella', 'él', 'elle'],
	fr: ['elle', 'il', 'iel'],
	it: ['lei', 'lui', 'loro'],
	pt: ['ela/dela', 'ele/dele', 'elu/delu']
};

/** Suggestions for a UI language (falls back to English). */
export function getPronounSuggestions(locale: string): readonly string[] {
	return PRONOUN_SUGGESTIONS[locale] ?? PRONOUN_SUGGESTIONS.en;
}
