import { render, screen } from '@testing-library/svelte';
import { describe, it, expect, vi } from 'vitest';
import PollResultsView from './PollResultsView.svelte';
import type { PollResultsSchema } from '$lib/api/generated/types.gen';

// The chart draws the aggregate only; voter attribution is what is under test.
vi.mock('$lib/components/questionnaires/McQuestionChart.svelte', async () => ({
	default: (await import('$lib/test-utils/StubComponent.svelte')).default
}));

const USER_ID = '9f1c2d3e-4444-4555-8666-777788889999';

interface Voter {
	user_display_name: string | null;
	user_email: string | null;
}

function renderWith(voter: Voter): HTMLElement {
	const attributed = { ...voter, user_id: USER_ID };
	const results = {
		total_voters: 1,
		mc_question_stats: [
			{
				question_id: 'q1',
				question_text: 'Which day?',
				options: [{ option_id: 'o1', option_text: 'Friday', count: 1, voters: [attributed] }]
			}
		],
		free_text_responses: [{ answer: 'See you', answered_at: '2026-12-01T10:00:00Z', ...attributed }]
	} as unknown as PollResultsSchema;
	return render(PollResultsView, { props: { results, staffAnonymous: false } }).container;
}

describe('PollResultsView voter names', () => {
	it('shows a neutral text, never the user id, for a voter with no name or email', () => {
		const container = renderWith({ user_display_name: null, user_email: null });
		// One pill for the option voter, one for the free-text answer.
		expect(screen.getAllByText('Name not available')).toHaveLength(2);
		expect(container.innerHTML).not.toContain(USER_ID.slice(0, 8));
	});

	it('shows the name, with the email as the title', () => {
		renderWith({ user_display_name: 'Ada', user_email: 'ada@example.com' });
		const pills = screen.getAllByText('Ada');
		expect(pills).toHaveLength(2);
		for (const pill of pills) expect(pill).toHaveAttribute('title', 'ada@example.com');
		expect(screen.queryByText('Name not available')).not.toBeInTheDocument();
	});

	it('shows the email when there is no name', () => {
		renderWith({ user_display_name: null, user_email: 'ada@example.com' });
		expect(screen.getAllByText('ada@example.com')).toHaveLength(2);
		expect(screen.queryByText('Name not available')).not.toBeInTheDocument();
	});
});
