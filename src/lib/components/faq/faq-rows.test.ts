import { describe, it, expect } from 'vitest';
import {
	FAQ_ANSWER_MAX,
	FAQ_MAX_ENTRIES,
	FAQ_QUESTION_MAX,
	emptyFaqRow,
	entriesToRows,
	faqRowCompleteness,
	faqRowsValid,
	moveFaqRow,
	nextFaqRowId,
	rowsToEntries,
	type FaqRow
} from './faq-rows';

const row = (question: string, answer: string): FaqRow => ({
	id: nextFaqRowId(),
	question,
	answer
});

describe('faq-rows', () => {
	it('has the backend limits', () => {
		expect([FAQ_MAX_ENTRIES, FAQ_QUESTION_MAX, FAQ_ANSWER_MAX]).toEqual([50, 200, 2000]);
	});

	it('nextFaqRowId is monotonic', () => {
		const a = nextFaqRowId();
		expect(nextFaqRowId()).toBeGreaterThan(a);
	});

	it('entriesToRows keeps order and gives unique ids; handles null', () => {
		const rows = entriesToRows([
			{ question: 'B', answer: '2' },
			{ question: 'A', answer: '1' }
		]);
		expect(rows.map((r) => r.question)).toEqual(['B', 'A']);
		expect(new Set(rows.map((r) => r.id)).size).toBe(2);
		expect(entriesToRows(null)).toEqual([]);
		expect(entriesToRows(undefined)).toEqual([]);
	});

	it('emptyFaqRow is blank with a fresh id', () => {
		const a = emptyFaqRow();
		const b = emptyFaqRow();
		expect(a.question).toBe('');
		expect(a.answer).toBe('');
		expect(a.id).not.toBe(b.id);
	});

	it('classifies completeness', () => {
		expect(faqRowCompleteness(row('Q', 'A'))).toBe('complete');
		expect(faqRowCompleteness(row('', ''))).toBe('blank');
		expect(faqRowCompleteness(row('  ', ' \n '))).toBe('blank');
		expect(faqRowCompleteness(row('Q', ''))).toBe('invalid');
		expect(faqRowCompleteness(row('', 'A'))).toBe('invalid');
		expect(faqRowCompleteness(row('Q', '   '))).toBe('invalid');
	});

	it('enforces length limits', () => {
		expect(faqRowCompleteness(row('q'.repeat(200), 'A'))).toBe('complete');
		expect(faqRowCompleteness(row('q'.repeat(201), 'A'))).toBe('invalid');
		expect(faqRowCompleteness(row(' ' + 'q'.repeat(200) + ' ', 'A'))).toBe('complete');
		expect(faqRowCompleteness(row('Q', 'a'.repeat(2000)))).toBe('complete');
		expect(faqRowCompleteness(row('Q', 'a'.repeat(2001)))).toBe('invalid');
	});

	it('rowsToEntries drops blank and invalid rows, trims question, keeps answer as typed', () => {
		const entries = rowsToEntries([
			row('  Q1  ', '  answer\n'),
			row('', ''),
			row('Q only', ''),
			row('Q2', 'A2')
		]);
		expect(entries).toEqual([
			{ question: 'Q1', answer: '  answer\n' },
			{ question: 'Q2', answer: 'A2' }
		]);
	});

	it('faqRowsValid rejects invalid rows and accepts blank ones', () => {
		expect(faqRowsValid([])).toBe(true);
		expect(faqRowsValid([row('Q', 'A'), row('', '')])).toBe(true);
		expect(faqRowsValid([row('Q', 'A'), row('Q', '')])).toBe(false);
		expect(faqRowsValid([row('q'.repeat(201), 'A')])).toBe(false);
	});

	it('faqRowsValid caps complete rows at 50', () => {
		const fifty = Array.from({ length: 50 }, () => row('Q', 'A'));
		expect(faqRowsValid(fifty)).toBe(true);
		expect(faqRowsValid([...fifty, row('Q', 'A')])).toBe(false);
		expect(faqRowsValid([...fifty, row('', '')])).toBe(true);
	});

	it('moveFaqRow swaps neighbours without mutating', () => {
		const rows = [row('1', 'a'), row('2', 'b'), row('3', 'c')];
		const down = moveFaqRow(rows, 0, 1);
		expect(down.map((r) => r.question)).toEqual(['2', '1', '3']);
		expect(rows.map((r) => r.question)).toEqual(['1', '2', '3']);
		expect(moveFaqRow(rows, 2, -1).map((r) => r.question)).toEqual(['1', '3', '2']);
	});

	it('moveFaqRow is a no-op at the edges', () => {
		const rows = [row('1', 'a'), row('2', 'b')];
		expect(moveFaqRow(rows, 0, -1).map((r) => r.question)).toEqual(['1', '2']);
		expect(moveFaqRow(rows, 1, 1).map((r) => r.question)).toEqual(['1', '2']);
		expect(moveFaqRow(rows, 5, 1)).toEqual(rows);
	});

	it('counts code points like the backend, not UTF-16 units', () => {
		const emoji = '\u{1F600}'; // 1 code point, 2 UTF-16 units
		const answer = (n: number) => 'a'.repeat(n - 100) + emoji.repeat(100);
		expect(answer(2000).length).toBeGreaterThan(2000);
		expect(faqRowCompleteness(row('Q', answer(2000)))).toBe('complete');
		expect(faqRowCompleteness(row('Q', answer(2001)))).toBe('invalid');
		const question = (n: number) => 'q'.repeat(n - 50) + emoji.repeat(50);
		expect(faqRowCompleteness(row(question(200), 'A'))).toBe('complete');
		expect(faqRowCompleteness(row(question(201), 'A'))).toBe('invalid');
	});
});
