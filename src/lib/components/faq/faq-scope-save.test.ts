import { describe, it, expect, vi } from 'vitest';
import { saveWithConflictRetry, sameEntries, type ScopeSaveResult } from './faq-scope-save';

const a = [{ question: 'Q1', answer: 'A1' }];
const b = [{ question: 'Q2', answer: 'A2' }];
const ok = (etag: string, entries: ScopeSaveResult['entries'] = null): ScopeSaveResult => ({
	entries,
	etag,
	status: 200
});
const stale: ScopeSaveResult = { entries: null, etag: null, status: 412 };

describe('sameEntries', () => {
	it('compares content and order', () => {
		expect(sameEntries(a, [{ ...a[0] }])).toBe(true);
		expect(sameEntries(a, b)).toBe(false);
		expect(sameEntries([], a)).toBe(false);
		const two = [...a, ...b];
		expect(sameEntries(two, [...b, ...a])).toBe(false);
	});
});

describe('saveWithConflictRetry', () => {
	it('saves with the held ETag and returns the new one', async () => {
		const save = vi.fn().mockResolvedValue(ok('"v2"'));
		const reload = vi.fn();
		const out = await saveWithConflictRetry({
			entries: b,
			etag: '"v1"',
			baseline: a,
			save,
			reload
		});
		expect(save).toHaveBeenCalledWith(b, '"v1"');
		expect(out).toEqual({ kind: 'saved', entries: b, etag: '"v2"' });
		expect(reload).not.toHaveBeenCalled();
	});

	it('uses the entries of the response when it has them', async () => {
		const save = vi.fn().mockResolvedValue(ok('"v2"', a));
		const out = await saveWithConflictRetry({
			entries: b,
			etag: null,
			baseline: a,
			save,
			reload: vi.fn()
		});
		expect(out).toEqual({ kind: 'saved', entries: a, etag: '"v2"' });
	});

	it('retries once with the fresh ETag when the server FAQ is unchanged', async () => {
		const save = vi.fn().mockResolvedValueOnce(stale).mockResolvedValueOnce(ok('"v3"'));
		const reload = vi.fn().mockResolvedValue({ entries: a, etag: '"v2"' });
		const out = await saveWithConflictRetry({
			entries: b,
			etag: '"v1"',
			baseline: a,
			save,
			reload
		});
		expect(save).toHaveBeenNthCalledWith(2, b, '"v2"');
		expect(out).toEqual({ kind: 'saved', entries: b, etag: '"v3"' });
	});

	it('reports a conflict, with no retry, when the server FAQ changed', async () => {
		const save = vi.fn().mockResolvedValue(stale);
		const server = { entries: b, etag: '"v2"' };
		const out = await saveWithConflictRetry({
			entries: a,
			etag: '"v1"',
			baseline: a,
			save,
			reload: vi.fn().mockResolvedValue(server)
		});
		expect(save).toHaveBeenCalledTimes(1);
		expect(out).toEqual({ kind: 'conflict', server });
	});

	it('does not retry twice', async () => {
		const save = vi.fn().mockResolvedValue(stale);
		const reload = vi.fn().mockResolvedValue({ entries: a, etag: '"v2"' });
		const out = await saveWithConflictRetry({
			entries: b,
			etag: '"v1"',
			baseline: a,
			save,
			reload
		});
		expect(save).toHaveBeenCalledTimes(2);
		expect(out.kind).toBe('conflict');
	});

	it('returns the error of a refused save', async () => {
		const error = { errors: { entries: ['Nope'] } };
		const save = vi.fn().mockResolvedValue({ entries: null, etag: null, status: 400, error });
		const out = await saveWithConflictRetry({
			entries: b,
			etag: null,
			baseline: a,
			save,
			reload: vi.fn()
		});
		expect(out).toEqual({ kind: 'error', error });
	});

	it('turns a thrown error (network) into an error outcome', async () => {
		const boom = new Error('offline');
		const out = await saveWithConflictRetry({
			entries: b,
			etag: null,
			baseline: a,
			save: vi.fn().mockRejectedValue(boom),
			reload: vi.fn()
		});
		expect(out).toEqual({ kind: 'error', error: boom });
	});
});
