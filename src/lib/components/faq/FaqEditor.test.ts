import { render, screen } from '@testing-library/svelte';
import { describe, it, expect } from 'vitest';
import userEvent from '@testing-library/user-event';
import FaqEditorHarness from './FaqEditorHarness.test.svelte';

const three = [
	{ question: 'First', answer: 'a' },
	{ question: 'Second', answer: 'b' },
	{ question: 'Third', answer: 'c' }
];
const questions = (): string[] => JSON.parse(screen.getByTestId('questions').textContent ?? '[]');

describe('FaqEditor', () => {
	it('shows the empty state with no rows', () => {
		render(FaqEditorHarness);
		expect(screen.getByText('No questions yet')).toBeInTheDocument();
	});

	it('focuses the new question after "Add question"', async () => {
		const user = userEvent.setup();
		render(FaqEditorHarness);
		await user.click(screen.getByRole('button', { name: 'Add question' }));
		expect(screen.getByLabelText(/^Question 1/)).toHaveFocus();
		expect(screen.getByText('1 of 50 questions')).toBeInTheDocument();
	});

	it('disables move buttons at the edges', () => {
		render(FaqEditorHarness, { props: { initial: three } });
		expect(screen.getByRole('button', { name: 'Move question 1 up' })).toBeDisabled();
		expect(screen.getByRole('button', { name: 'Move question 3 down' })).toBeDisabled();
		expect(screen.getByRole('button', { name: 'Move question 2 up' })).toBeEnabled();
	});

	it('moves a row down and keeps focus on its move-down button', async () => {
		const user = userEvent.setup();
		render(FaqEditorHarness, { props: { initial: three } });
		await user.click(screen.getByRole('button', { name: 'Move question 1 down' }));
		expect(questions()).toEqual(['Second', 'First', 'Third']);
		expect(screen.getByRole('button', { name: 'Move question 2 down' })).toHaveFocus();
	});

	it('focuses the other move button when the same one becomes disabled', async () => {
		const user = userEvent.setup();
		render(FaqEditorHarness, { props: { initial: three } });
		await user.click(screen.getByRole('button', { name: 'Move question 2 down' }));
		expect(questions()).toEqual(['First', 'Third', 'Second']);
		expect(screen.getByRole('button', { name: 'Move question 3 up' })).toHaveFocus();
	});

	it('moves a row up', async () => {
		const user = userEvent.setup();
		render(FaqEditorHarness, { props: { initial: three } });
		await user.click(screen.getByRole('button', { name: 'Move question 3 up' }));
		expect(questions()).toEqual(['First', 'Third', 'Second']);
		expect(screen.getByRole('button', { name: 'Move question 2 up' })).toHaveFocus();
	});

	it('removes a row', async () => {
		const user = userEvent.setup();
		render(FaqEditorHarness, { props: { initial: three } });
		await user.click(screen.getByRole('button', { name: 'Remove question 2' }));
		expect(questions()).toEqual(['First', 'Third']);
	});

	it('moves focus to the next row Remove button after a removal', async () => {
		const user = userEvent.setup();
		render(FaqEditorHarness, { props: { initial: three } });
		screen.getByRole('button', { name: 'Remove question 2' }).focus();
		await user.keyboard('{Enter}');
		expect(questions()).toEqual(['First', 'Third']);
		expect(screen.getByRole('button', { name: 'Remove question 2' })).toHaveFocus();
	});

	it('focuses the previous Remove button after removing the last row', async () => {
		const user = userEvent.setup();
		render(FaqEditorHarness, { props: { initial: three } });
		screen.getByRole('button', { name: 'Remove question 3' }).focus();
		await user.keyboard('{Enter}');
		expect(screen.getByRole('button', { name: 'Remove question 2' })).toHaveFocus();
	});

	it('focuses Add question after removing the only row', async () => {
		const user = userEvent.setup();
		render(FaqEditorHarness, { props: { initial: [three[0]] } });
		screen.getByRole('button', { name: 'Remove question 1' }).focus();
		await user.keyboard('{Enter}');
		expect(screen.getByRole('button', { name: 'Add question' })).toHaveFocus();
	});

	it('counts emoji as one character in the counter', () => {
		const answer = '\u{1F600}'.repeat(10);
		render(FaqEditorHarness, { props: { initial: [{ question: 'Q', answer }] } });
		expect(screen.getByText(/^10 \/ 2000/)).toBeInTheDocument();
	});

	it('disables add at 50 rows and says why', () => {
		const fifty = Array.from({ length: 50 }, (_, i) => ({ question: `Q${i}`, answer: 'a' }));
		render(FaqEditorHarness, { props: { initial: fifty } });
		expect(screen.getByRole('button', { name: 'Add question' })).toBeDisabled();
		expect(screen.getByText('You can add up to 50 questions.')).toBeInTheDocument();
	});

	it('shows no errors until attempted, then flags a half-filled row', () => {
		const half = [{ question: 'Only question', answer: '' }];
		const { unmount } = render(FaqEditorHarness, { props: { initial: half } });
		expect(screen.queryByRole('alert')).toBeNull();
		unmount();
		render(FaqEditorHarness, { props: { initial: half, attempted: true } });
		expect(screen.getByRole('alert')).toHaveTextContent('Write an answer, or remove this entry.');
	});

	it('flags a missing question and a too-long question when attempted', () => {
		render(FaqEditorHarness, {
			props: {
				initial: [
					{ question: '', answer: 'x' },
					{ question: 'q'.repeat(201), answer: 'x' }
				],
				attempted: true
			}
		});
		const texts = screen.getAllByRole('alert').map((a) => a.textContent);
		expect(texts).toContain('Write a question, or remove this entry.');
		expect(texts).toContain('This text is too long.');
		expect(screen.getByLabelText(/^Question 1/)).toHaveAttribute('aria-invalid', 'true');
	});

	it('shows character counters', async () => {
		const user = userEvent.setup();
		render(FaqEditorHarness, { props: { initial: [{ question: 'abc', answer: 'hello' }] } });
		expect(screen.getByText('3 / 200 characters')).toBeInTheDocument();
		expect(screen.getByText('5 / 2000 characters')).toBeInTheDocument();
		await user.type(screen.getByLabelText(/^Question 1/), 'de');
		expect(screen.getByText('5 / 200 characters')).toBeInTheDocument();
	});
});
