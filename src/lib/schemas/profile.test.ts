import { describe, expect, it } from 'vitest';
import { profileUpdateSchema } from './profile';

describe('profile schema: pronouns', () => {
	const parse = (length: number) =>
		profileUpdateSchema.safeParse({ pronouns: 'a'.repeat(length), language: 'en' });

	it('accepts 100 characters', () => {
		expect(parse(100).success).toBe(true);
	});

	it('refuses 101 characters', () => {
		const result = parse(101);
		expect(result.success).toBe(false);
		expect(result.error?.issues.map((issue) => issue.path[0])).toEqual(['pronouns']);
	});
});
