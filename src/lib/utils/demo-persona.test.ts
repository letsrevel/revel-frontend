import { describe, it, expect, beforeEach } from 'vitest';
import { dismissPersonaIfRemoved, withPersonaTag } from './demo-persona';

const url = (search: string) => new URL(`https://demo.example.test/events${search}`);

beforeEach(() => {
	document.cookie = 'demo_persona_cleared=; path=/; max-age=0';
});

describe('withPersonaTag', () => {
	it('adds the tag only while the URL names no tags', () => {
		expect(withPersonaTag({}, url(''), 'larp')).toEqual({ tags: ['larp'] });
		expect(withPersonaTag({ tags: ['queer'] }, url('?tags=queer'), 'larp').tags).toEqual(['queer']);
		expect(withPersonaTag({}, url(''), null)).toEqual({});
	});

	it('adds no tag to an organization-scoped URL', () => {
		expect(withPersonaTag({}, url('?organization=abc'), 'larp')).toEqual({});
	});
});

describe('dismissPersonaIfRemoved', () => {
	it('sets the cleared cookie when the persona tag is removed', () => {
		expect(dismissPersonaIfRemoved('larp', ['larp', 'x'], ['x'])).toBe(true);
		expect(document.cookie).toContain('demo_persona_cleared=larp');
	});

	it('sets the cleared cookie when the last other tag is removed', () => {
		expect(dismissPersonaIfRemoved('larp', ['x'], [])).toBe(true);
		expect(document.cookie).toContain('demo_persona_cleared=larp');
	});

	it('keeps the default when the last tag is removed on an organization list', () => {
		expect(dismissPersonaIfRemoved('larp', ['x'], [], true)).toBe(false);
		expect(document.cookie).not.toContain('demo_persona_cleared');
	});

	it('still dismisses when the persona tag is removed on an organization list', () => {
		expect(dismissPersonaIfRemoved('larp', ['larp'], [], true)).toBe(true);
	});

	it.each<[string, string | null, string[], string[]]>([
		['another filter changes', 'larp', ['larp'], ['larp', 'x']],
		['another tag remains', 'larp', ['x', 'y'], ['y']],
		['there were no tags', 'larp', [], []],
		['there is no persona', null, ['larp'], []]
	])('does nothing when %s', (_label, persona, current, next) => {
		expect(dismissPersonaIfRemoved(persona, current, next)).toBe(false);
		expect(document.cookie).not.toContain('demo_persona_cleared');
	});
});
