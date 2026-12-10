import { render, screen } from '@testing-library/svelte';
import { describe, it, expect } from 'vitest';
import MembershipFlowSummary from './MembershipFlowSummary.svelte';
import * as m from '$lib/paraglide/messages.js';
import { membershipFlowSummary } from '$lib/utils/membership-flow';

type Props = {
	acceptsRequests: boolean;
	hasQuestionnaire: boolean;
	questionnaireName: string | null;
	requiresApproval: boolean;
};

const cases: Record<string, Props> = {
	closed: {
		acceptsRequests: false,
		hasQuestionnaire: false,
		questionnaireName: null,
		requiresApproval: false
	},
	instant: {
		acceptsRequests: true,
		hasQuestionnaire: false,
		questionnaireName: null,
		requiresApproval: false
	},
	'questionnaire + instant': {
		acceptsRequests: true,
		hasQuestionnaire: true,
		questionnaireName: 'Vibe check',
		requiresApproval: false
	},
	review: {
		acceptsRequests: true,
		hasQuestionnaire: false,
		questionnaireName: null,
		requiresApproval: true
	},
	'questionnaire + review': {
		acceptsRequests: true,
		hasQuestionnaire: true,
		questionnaireName: 'Vibe check',
		requiresApproval: true
	}
};

describe('MembershipFlowSummary', () => {
	it.each(Object.entries(cases))('renders the sentence for %s', (_name, props) => {
		render(MembershipFlowSummary, { props });
		const sentence = membershipFlowSummary(props);
		expect(sentence).not.toBe('');
		expect(screen.getByText(sentence)).toBeInTheDocument();
		expect(screen.getByText(sentence)).toHaveAttribute('aria-live', 'polite');
	});

	it('shows the questionnaire name', () => {
		render(MembershipFlowSummary, { props: cases['questionnaire + review'] });
		expect(screen.getByTestId('membership-flow-summary').textContent).toContain('Vibe check');
	});

	it('renders distinct sentences for the five cases', () => {
		const all = new Set(Object.values(cases).map((p) => membershipFlowSummary(p)));
		expect(all.size).toBe(5);
	});

	it('updates when props change', async () => {
		const { rerender } = render(MembershipFlowSummary, { props: cases.closed });
		expect(screen.getByText(membershipFlowSummary(cases.closed))).toBeInTheDocument();
		await rerender(cases.review);
		expect(screen.getByText(membershipFlowSummary(cases.review))).toBeInTheDocument();
		expect(screen.queryByText(membershipFlowSummary(cases.closed))).not.toBeInTheDocument();
	});
	it('adds the paid-plan note only while people can join', async () => {
		const { rerender } = render(MembershipFlowSummary, { props: cases.instant });
		expect(screen.getByText(m['membershipFlow.summaryPaidNote']())).toBeInTheDocument();
		await rerender(cases.closed);
		expect(screen.queryByText(m['membershipFlow.summaryPaidNote']())).toBeNull();
	});
});
