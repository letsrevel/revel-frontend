import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
	clearGuestDraft,
	dropQuestionnaireDraft,
	readGuestDraft,
	questionnaireDraft,
	writeGuestDraft,
	type GuestDraft
} from './guest-questionnaire-draft';

const KEY = 'revel:guest-questionnaire-draft:ev-1';
const DAY = 24 * 60 * 60 * 1000;
const NOW = new Date('2026-12-30T12:00:00Z').getTime();
const DRAFT: GuestDraft = { step: 1, skipped: ['q-3'], answers: { 'q-1': { a: 'x' }, 'q-2': 'y' } };

function stored(overrides: Record<string, unknown> = {}): string {
	return JSON.stringify({ version: 1, savedAt: NOW, ...DRAFT, ...overrides });
}

beforeEach(() => {
	sessionStorage.clear();
	vi.useFakeTimers();
	vi.setSystemTime(NOW);
});

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

describe('guest questionnaire draft', () => {
	it('keeps one draft per event, with the time of the first save', () => {
		writeGuestDraft('ev-1', DRAFT);
		vi.setSystemTime(NOW + 1000);
		writeGuestDraft('ev-1', { ...DRAFT, step: 2 });

		expect(readGuestDraft('ev-1')).toEqual({ version: 1, savedAt: NOW, ...DRAFT, step: 2 });
		expect(readGuestDraft('ev-2')).toBeNull();

		clearGuestDraft('ev-1');
		expect(sessionStorage.getItem(KEY)).toBeNull();
	});

	it('never stores a field that is not part of the draft', () => {
		const withContact = {
			...DRAFT,
			email: 'ada@example.com',
			first_name: 'Ada',
			pronouns: 'they/them'
		};

		writeGuestDraft('ev-1', withContact);

		const raw = sessionStorage.getItem(KEY) ?? '';
		expect(Object.keys(JSON.parse(raw)).sort()).toEqual([
			'answers',
			'savedAt',
			'skipped',
			'step',
			'version'
		]);
		expect(raw).not.toMatch(/ada|they\/them/i);
	});

	it('does not live longer than 24 hours because of later saves', () => {
		writeGuestDraft('ev-1', DRAFT);
		vi.setSystemTime(NOW + DAY - 1);
		writeGuestDraft('ev-1', { ...DRAFT, step: 2 });
		dropQuestionnaireDraft('ev-1', 'q-2');
		vi.setSystemTime(NOW + DAY + 1);
		expect(readGuestDraft('ev-1')).toBeNull();
	});

	it('starts again with the time of now after an old draft', () => {
		sessionStorage.setItem(KEY, stored({ savedAt: NOW - DAY - 1 }));
		writeGuestDraft('ev-1', DRAFT);
		expect(readGuestDraft('ev-1')?.savedAt).toBe(NOW);
	});

	it('keeps a draft that is 24 hours old', () => {
		sessionStorage.setItem(KEY, stored());
		expect(readGuestDraft('ev-1', NOW + DAY)).not.toBeNull();
	});

	it.each([
		['is older than 24 hours', stored({ savedAt: NOW - DAY - 1 })],
		['is from the future', stored({ savedAt: NOW + 1 })],
		['has another version', stored({ version: 2 })],
		['has a wrong shape', stored({ skipped: 'q-3' })],
		['is not JSON', '{']
	])('removes a draft that %s', (_name, raw) => {
		sessionStorage.setItem(KEY, raw);

		expect(readGuestDraft('ev-1')).toBeNull();
		expect(sessionStorage.getItem(KEY)).toBeNull();
	});

	it('gives the answers of one questionnaire without removing them', () => {
		writeGuestDraft('ev-1', DRAFT);

		expect(questionnaireDraft('ev-1', 'q-1')).toEqual({ a: 'x' });
		expect(questionnaireDraft('ev-1', 'q-1')).toEqual({ a: 'x' });
		expect(questionnaireDraft('ev-1', 'q-9')).toBeNull();
		expect(questionnaireDraft('ev-2', 'q-1')).toBeNull();
	});

	it('drops one questionnaire, then the whole key with the last one', () => {
		writeGuestDraft('ev-1', DRAFT);

		dropQuestionnaireDraft('ev-1', 'q-1');
		expect(readGuestDraft('ev-1')?.answers).toEqual({ 'q-2': 'y' });

		dropQuestionnaireDraft('ev-1', 'q-2');
		expect(sessionStorage.getItem(KEY)).toBeNull();
	});

	it('does nothing when storage throws', () => {
		const fail = (): never => {
			throw new Error('denied');
		};
		vi.stubGlobal('sessionStorage', { getItem: fail, setItem: fail, removeItem: fail });

		expect(() => writeGuestDraft('ev-1', DRAFT)).not.toThrow();
		expect(readGuestDraft('ev-1')).toBeNull();
		expect(questionnaireDraft('ev-1', 'q-1')).toBeNull();
		expect(() => dropQuestionnaireDraft('ev-1', 'q-1')).not.toThrow();
		expect(() => clearGuestDraft('ev-1')).not.toThrow();
	});

	it('does nothing on the server', () => {
		sessionStorage.setItem(KEY, stored());
		vi.stubGlobal('window', undefined);

		expect(() => writeGuestDraft('ev-1', DRAFT)).not.toThrow();
		expect(readGuestDraft('ev-1')).toBeNull();
		expect(() => clearGuestDraft('ev-1')).not.toThrow();
	});
});
