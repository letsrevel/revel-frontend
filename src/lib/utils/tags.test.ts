import { describe, it, expect } from 'vitest';
import {
	cleanTagName,
	tagKey,
	hasTag,
	toggleTag,
	dedupeTags,
	diffTags,
	parseTagsParam,
	keepStoredCasing,
	rebaseTags
} from './tags';

describe('cleanTagName', () => {
	it('trims and strips every leading #', () => {
		expect(cleanTagName('##fun ')).toBe('fun');
		expect(cleanTagName('  #fun')).toBe('fun');
	});

	it('returns an empty string for a bare #', () => {
		expect(cleanTagName('#')).toBe('');
	});

	it('keeps the letter case', () => {
		expect(cleanTagName('#Fun')).toBe('Fun');
	});
});

describe('tagKey', () => {
	it('folds case and cleans', () => {
		expect(tagKey('#Fun ')).toBe('fun');
		expect(tagKey('FUN')).toBe(tagKey('fun'));
	});

	// Documentation only: toLowerCase, not toLocaleLowerCase, so the key does not
	// depend on the UI language (Turkish dotted/dotless I).
	it('folds INFO to info', () => {
		expect(tagKey('INFO')).toBe('info');
	});

	it('folds a capital sigma to σ, as PostgreSQL LOWER does', () => {
		expect(tagKey('ΧΟΡΟΣ')).toBe('χοροσ');
		expect(tagKey('ΧΟΡΟΣ')).toBe(tagKey('χοροσ'));
		expect(tagKey('ΑΣ')).toBe('ασ');
	});

	it('keeps a typed final sigma distinct, as PostgreSQL LOWER does', () => {
		expect(tagKey('ας')).toBe('ας');
		expect(tagKey('χορος')).not.toBe(tagKey('ΧΟΡΟΣ'));
	});

	it('folds a capital dotted I to a plain i, as PostgreSQL LOWER does', () => {
		expect(tagKey('İstanbul')).toBe('istanbul');
	});

	it('sends no add or remove when a Greek tag changes only its case', () => {
		expect(diffTags(['ΧΟΡΟΣ'], ['χοροσ'])).toEqual({ added: [], removed: [] });
		expect(diffTags(['ΧΟΡΟΣ'], ['χορος'])).toEqual({ added: ['χορος'], removed: ['ΧΟΡΟΣ'] });
	});
});

describe('hasTag', () => {
	it('matches regardless of case and leading #', () => {
		expect(hasTag(['Fun', 'x'], 'fun')).toBe(true);
		expect(hasTag(['fun'], '#FUN')).toBe(true);
	});

	it('is false when no tag matches', () => {
		expect(hasTag(['Fun'], 'party')).toBe(false);
		expect(hasTag([], 'fun')).toBe(false);
	});
});

describe('toggleTag', () => {
	it('removes every case variant of the tag', () => {
		expect(toggleTag(['fun', 'Fun'], 'FUN')).toEqual([]);
	});

	it('adds to an empty list', () => {
		expect(toggleTag([], 'Fun')).toEqual(['Fun']);
	});

	it('appends the name with the casing it was given', () => {
		expect(toggleTag(['x'], 'Fun')).toEqual(['x', 'Fun']);
	});

	it('removes a stored tag when given the #-prefixed name', () => {
		expect(toggleTag(['Fun', 'x'], '#fun')).toEqual(['x']);
	});

	it('does not change the input list', () => {
		const list = ['Fun'];
		toggleTag(list, 'fun');
		expect(list).toEqual(['Fun']);
	});
});

describe('dedupeTags', () => {
	it('keeps the first tag of each key', () => {
		expect(dedupeTags(['fun', 'Fun', 'FUN', 'x'])).toEqual(['fun', 'x']);
	});

	it('drops names that clean to empty', () => {
		expect(dedupeTags(['', '#', ' ', 'a'])).toEqual(['a']);
	});
});

describe('diffTags', () => {
	it('treats a change of letter case only as no change', () => {
		expect(diffTags(['Fun'], ['fun'])).toEqual({ added: [], removed: [] });
	});

	it('reports a real add', () => {
		expect(diffTags(['a'], ['a', 'b'])).toEqual({ added: ['b'], removed: [] });
	});

	it('reports a real remove', () => {
		expect(diffTags(['a', 'b'], ['a'])).toEqual({ added: [], removed: ['b'] });
	});
});

describe('parseTagsParam', () => {
	it('returns undefined when no tag remains', () => {
		expect(parseTagsParam(null)).toBeUndefined();
		expect(parseTagsParam('')).toBeUndefined();
		expect(parseTagsParam('#')).toBeUndefined();
		expect(parseTagsParam(' , #')).toBeUndefined();
	});

	it('removes case duplicates and keeps the first spelling', () => {
		expect(parseTagsParam('fun,Fun,x')).toEqual(['fun', 'x']);
	});
});

describe('keepStoredCasing', () => {
	it('uses the stored spelling for a tag with the same key', () => {
		expect(keepStoredCasing(['fun', 'new'], ['Fun'])).toEqual(['Fun', 'new']);
	});

	it('does not change the input lists', () => {
		const current = ['fun'];
		keepStoredCasing(current, ['Fun']);
		expect(current).toEqual(['fun']);
	});
});

describe('rebaseTags', () => {
	it('applies the local add and remove onto the new list', () => {
		expect(rebaseTags(['a', 'b'], ['a', 'mine'], ['a', 'b', 'theirs'])).toEqual([
			'a',
			'theirs',
			'mine'
		]);
	});

	it('does not duplicate an add that the new list holds, and keeps its casing', () => {
		expect(rebaseTags([], ['fun'], ['Fun'])).toEqual(['Fun']);
	});

	it('removes by key', () => {
		expect(rebaseTags(['Fun'], [], ['fun', 'x'])).toEqual(['x']);
	});

	it('takes the casing of the new list after a local case-only edit', () => {
		expect(rebaseTags(['Fun'], ['fun'], ['FUN'])).toEqual(['FUN']);
	});

	it('drops a tag that the new list no longer holds when it had no local edit', () => {
		expect(rebaseTags(['gone'], ['gone'], [])).toEqual([]);
	});
});
