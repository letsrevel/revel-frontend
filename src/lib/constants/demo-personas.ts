/**
 * Demo personas for tailored sales demos (`?persona=larp`, demo mode only).
 *
 * The keys match the backend demo seed: account `<key>.owner@example.com`, and
 * a persona organization and events tagged `<key>`.
 */
export const DEMO_PERSONAS = [
	'larp',
	'theatre',
	'queer',
	'sexpositive',
	'tantra',
	'verein',
	'conference',
	'comedy',
	'venue'
] as const;

export type DemoPersona = (typeof DEMO_PERSONAS)[number];

/** The landing query param. Deliberately not a filter param such as `tags`. */
export const PERSONA_PARAM = 'persona';
/** Remembers the persona of the visitor (httpOnly, set by the server). */
export const PERSONA_COOKIE = 'demo_persona';
/** Set in the browser when the visitor removes the persona pre-filter. */
export const PERSONA_CLEARED_COOKIE = 'demo_persona_cleared';
export const PERSONA_COOKIE_MAX_AGE = 60 * 60 * 24 * 30;

export function parseDemoPersona(value: string | null | undefined): DemoPersona | null {
	return DEMO_PERSONAS.find((persona) => persona === value) ?? null;
}
