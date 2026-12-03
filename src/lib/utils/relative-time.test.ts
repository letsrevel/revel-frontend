import { afterEach, describe, expect, it } from 'vitest';
import { setLocale } from '$lib/paraglide/runtime.js';
import { formatRelativeToNow } from './relative-time';

afterEach(() => setLocale('en', { reload: false }));

const threeDaysAgo = (): Date => new Date(Date.now() - 3 * 24 * 60 * 60 * 1000);

describe('formatRelativeToNow', () => {
	it('uses English for en', () => {
		setLocale('en', { reload: false });
		expect(formatRelativeToNow(threeDaysAgo())).toContain('ago');
	});

	it('uses German for de and accepts ISO strings', () => {
		setLocale('de', { reload: false });
		expect(formatRelativeToNow(threeDaysAgo().toISOString())).toContain('vor');
	});

	it('uses Brazilian Portuguese for pt ("cerca de", not European "aproximadamente")', () => {
		setLocale('pt', { reload: false });
		const text = formatRelativeToNow(new Date(Date.now() - 400 * 24 * 60 * 60 * 1000));
		expect(text).toContain('cerca de');
		expect(text).not.toContain('aproximadamente');
	});
});
