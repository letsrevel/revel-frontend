import { describe, it, expect, vi } from 'vitest';

const { warning } = vi.hoisted(() => ({ warning: vi.fn() }));
vi.mock('$lib/server/logger', () => ({ log: { warning } }));

import { loadScopeFaq } from './faq';

const entry = { question: 'Q?', answer: 'A' };

describe('loadScopeFaq', () => {
	it('returns the faq of a 200 answer', async () => {
		const res = { data: { faq: [entry] }, response: { status: 200 } };
		expect(await loadScopeFaq(Promise.resolve(res), 'series')).toEqual([entry]);
	});

	it('returns [] when the answer has no faq', async () => {
		const res = { data: {}, response: { status: 200 } };
		expect(await loadScopeFaq(Promise.resolve(res), 'series')).toEqual([]);
	});

	it('returns [] silently for a 404', async () => {
		warning.mockClear();
		const res = { data: undefined, response: { status: 404 } };
		expect(await loadScopeFaq(Promise.resolve(res), 'org')).toEqual([]);
		expect(warning).not.toHaveBeenCalled();
	});

	it('returns [] and warns on a thrown error', async () => {
		warning.mockClear();
		expect(await loadScopeFaq(Promise.reject(new Error('boom')), 'org')).toEqual([]);
		expect(warning).toHaveBeenCalledOnce();
	});

	it('returns [] and warns on a network failure without a response', async () => {
		warning.mockClear();
		const res = { data: undefined, response: undefined };
		expect(await loadScopeFaq(Promise.resolve(res), 'org')).toEqual([]);
		expect(warning).toHaveBeenCalledOnce();
	});
});
