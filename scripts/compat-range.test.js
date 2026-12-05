import { describe, expect, it } from 'vitest';
import { parseRange } from './compat-range.mjs';

describe('parseRange', () => {
	it('parses a valid range', () => {
		expect(parseRange('>=3.7.0 <4.0.0')).toEqual([
			['>=', [3, 7, 0]],
			['<', [4, 0, 0]]
		]);
	});

	it('accepts every operator and a single comparator', () => {
		for (const op of ['>=', '>', '<=', '<', '==']) {
			expect(parseRange(`${op}1.2.3`)).toEqual([[op, [1, 2, 3]]]);
		}
	});

	it('accepts extra spaces, leading and trailing', () => {
		expect(parseRange('  >=3.7.0    <4.0.0  ')).toEqual([
			['>=', [3, 7, 0]],
			['<', [4, 0, 0]]
		]);
	});

	it('accepts four comparators', () => {
		expect(parseRange('>=1.0.0 >1.0.1 <=2.0.0 <3.0.0')).toHaveLength(4);
	});

	it('rejects an empty range', () => {
		expect(() => parseRange('')).toThrow();
		expect(() => parseRange('   ')).toThrow();
	});

	it('rejects a bad operator', () => {
		expect(() => parseRange('=>3.7.0')).toThrow();
		expect(() => parseRange('=3.7.0')).toThrow();
		expect(() => parseRange('^3.7.0')).toThrow();
		expect(() => parseRange('3.7.0')).toThrow();
	});

	it('rejects a space between operator and version', () => {
		expect(() => parseRange('>= 3.7.0')).toThrow();
	});

	it('rejects a two-part version', () => {
		expect(() => parseRange('>=3.7')).toThrow();
	});

	it('rejects a v prefix', () => {
		expect(() => parseRange('>=v3.7.0')).toThrow();
	});

	it('rejects a prerelease suffix', () => {
		expect(() => parseRange('>=3.7.0-rc1')).toThrow();
	});

	it('rejects five comparators', () => {
		expect(() => parseRange('>=1.0.0 >1.0.1 <=2.0.0 <3.0.0 <4.0.0')).toThrow();
	});

	it('rejects a tab separator and non-ASCII digits', () => {
		expect(() => parseRange('>=3.7.0\t<4.0.0')).toThrow();
		expect(() => parseRange('>=٣.7.0')).toThrow();
	});
});
