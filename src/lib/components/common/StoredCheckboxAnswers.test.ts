import { render, screen, within } from '@testing-library/svelte';
import { describe, expect, it } from 'vitest';
import * as m from '$lib/paraglide/messages.js';
import { formatDateTime } from '$lib/utils/date';
import type { StoredAnswer } from '$lib/utils/stored-checkbox-answers';
import StoredCheckboxAnswers from './StoredCheckboxAnswers.svelte';

function answer(overrides: Partial<StoredAnswer>): StoredAnswer {
	return {
		scope: 'event',
		tier_name: null,
		text: 'I accept the house rules.',
		required: true,
		accepted: true,
		...overrides
	};
}

const TIME = '2026-12-01T10:00:00Z';
const LATER = '2026-12-05T18:30:00Z';
const on = (time: string) => m['checkboxes.answeredAt']({ date: formatDateTime(time) });
const group = (name: string) => screen.getByRole('region', { name });

describe('StoredCheckboxAnswers', () => {
	it('groups the event answers and the tier answers by tier name', () => {
		render(StoredCheckboxAnswers, {
			props: {
				answers: [
					answer({ text: 'Event rule.' }),
					answer({ scope: 'tier', tier_name: 'VIP', text: 'VIP rule.' }),
					answer({ scope: 'tier', tier_name: 'Standard', text: 'Standard rule.' }),
					answer({ scope: 'tier', tier_name: 'VIP', text: 'Second VIP rule.' })
				]
			}
		});

		const event = group(m['checkboxes.legendEvent']());
		expect(within(event).getByText('Event rule.')).toBeInTheDocument();
		expect(within(event).queryByText('VIP rule.')).not.toBeInTheDocument();
		const vip = group(m['checkboxes.legendTier']({ tierName: 'VIP' }));
		expect(within(vip).getAllByRole('listitem')).toHaveLength(2);
		const standard = group(m['checkboxes.legendTier']({ tierName: 'Standard' }));
		expect(within(standard).getByText('Standard rule.')).toBeInTheDocument();
	});

	it('says in words what was ticked and what was required, with no inputs', () => {
		render(StoredCheckboxAnswers, {
			props: {
				answers: [
					answer({ text: 'Rule.' }),
					answer({ text: 'Photos.', required: false, accepted: false })
				]
			}
		});

		const [rule, photos] = screen.getAllByRole('listitem');
		expect(within(rule).getByText(m['checkboxes.answerAccepted']())).toBeInTheDocument();
		expect(within(rule).getByText(m['checkboxes.required']())).toBeInTheDocument();
		expect(within(photos).getByText(m['checkboxes.answerNotAccepted']())).toBeInTheDocument();
		expect(within(photos).getByText(m['checkboxes.optional']())).toBeInTheDocument();
		// A normal answer of an optional box is not an error.
		expect(within(photos).getByTestId('status-badge')).toHaveClass('bg-muted');
		expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
	});

	it('renders the markdown of the text, with links in a new tab', () => {
		render(StoredCheckboxAnswers, {
			props: { answers: [answer({ text: 'Read [the rules](https://example.com/rules).' })] }
		});

		const link = screen.getByRole('link', { name: 'the rules' });
		expect(link).toHaveAttribute('target', '_blank');
		expect(link).toHaveAttribute('href', 'https://example.com/rules');
		expect(screen.getByText(m['checkboxes.linksNewTab']())).toBeInTheDocument();
	});

	it('shows the one time of a ticket or RSVP once', () => {
		render(StoredCheckboxAnswers, {
			props: { answers: [answer({}), answer({ text: 'Two.' })], answeredAt: TIME }
		});

		expect(screen.getAllByText(on(TIME))).toHaveLength(1);
		for (const item of screen.getAllByRole('listitem')) {
			expect(within(item).queryByText(on(TIME))).not.toBeInTheDocument();
		}
	});

	it('shows an equal time of register answers once', () => {
		render(StoredCheckboxAnswers, {
			props: {
				answers: [answer({ answered_at: TIME }), answer({ text: 'Two.', answered_at: TIME })]
			}
		});

		expect(screen.getAllByText(on(TIME))).toHaveLength(1);
	});

	it('shows different times on each entry', () => {
		render(StoredCheckboxAnswers, {
			props: {
				answers: [answer({ answered_at: TIME }), answer({ text: 'Two.', answered_at: LATER })]
			}
		});

		const [first, second] = screen.getAllByRole('listitem');
		expect(within(first).getByText(on(TIME))).toBeInTheDocument();
		expect(within(second).getByText(on(LATER))).toBeInTheDocument();
		expect(screen.getAllByText(on(TIME))).toHaveLength(1);
	});

	it('says that there are no answers', () => {
		render(StoredCheckboxAnswers, { props: { answers: [] } });

		expect(screen.getByText(m['checkboxes.answersEmpty']())).toBeInTheDocument();
		expect(screen.queryByRole('list')).not.toBeInTheDocument();
	});

	it('says "accepted at the check-in", not "ticked", for a check-in with the own code', () => {
		render(StoredCheckboxAnswers, {
			props: { answers: [answer({ accepted_via: 'check_in', answered_at: TIME })] }
		});
		const line = m['dayMember.registerAcceptedCheckIn']({ date: formatDateTime(TIME) });
		expect(screen.getByText(line)).toBeInTheDocument();
		expect(screen.queryByText(on(TIME))).not.toBeInTheDocument();
		const row = screen.getByRole('listitem');
		expect(within(row).getByText(m['dayMember.registerAccepted']())).toBeInTheDocument();
		expect(within(row).queryByText(m['checkboxes.answerAccepted']())).not.toBeInTheDocument();
	});

	it('claims no acceptance when staff informed the person', () => {
		const { container } = render(StoredCheckboxAnswers, {
			props: {
				answers: [answer({ text: 'Rule.', accepted_via: 'check_in_staff', answered_at: TIME })]
			}
		});
		const line = m['dayMember.registerInformedByStaff']({ date: formatDateTime(TIME) });
		expect(screen.getByText(line)).toBeInTheDocument();
		expect(container).toHaveTextContent('Rule.');
		expect(container).not.toHaveTextContent(/accept|ticked|answered/i);
	});

	it('claims nothing for a way that it does not know', () => {
		const { container } = render(StoredCheckboxAnswers, {
			props: {
				answers: [answer({ text: 'Rule.', accepted_via: 'later' as never, answered_at: TIME })]
			}
		});
		expect(container).toHaveTextContent('Rule.');
		expect(container).not.toHaveTextContent(/accept|ticked|answered/i);
	});
});
