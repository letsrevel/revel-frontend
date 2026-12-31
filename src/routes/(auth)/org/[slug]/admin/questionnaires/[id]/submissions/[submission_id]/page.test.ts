import { render, screen } from '@testing-library/svelte';
import { describe, it, expect } from 'vitest';
import type { PageData } from './$types';
import Page from './+page.svelte';
import * as m from '$lib/paraglide/messages.js';

const pronouns = 'x'.repeat(100);
const email = `${'a'.repeat(60)}@example.com`;

describe('questionnaire submission page', () => {
	// Pronouns can have 100 characters, and an email has no spaces. `break-words` does not lower the minimum
	// width, so the text would widen the page grid on a phone.
	it('wraps a long name, long pronouns and a long email', () => {
		render(Page, {
			props: {
				data: {
					organizationSlug: 'test-org',
					organization: { name: 'Test Org' },
					questionnaireId: 'q1',
					requiresEvaluation: false,
					navigation: null,
					submission: {
						id: 's1',
						submitted_at: '2026-07-20T10:00:00Z',
						answers: [],
						evaluation: null,
						metadata: null,
						questionnaire: { id: 'q1', name: 'Vetting' },
						user: { display_name: 'Ada Lovelace', email, pronouns }
					}
				} as unknown as PageData
			}
		});

		expect(screen.getByText(`(${pronouns})`).closest('p')).toHaveClass('[overflow-wrap:anywhere]');
		expect(screen.getByText(email)).toHaveClass('[overflow-wrap:anywhere]');
	});

	const reviewed = (answersDeleted: boolean, evaluatorId: string | null = 'u1') =>
		({
			organizationSlug: 'test-org',
			organization: { name: 'Test Org' },
			questionnaireId: 'q1',
			requiresEvaluation: true,
			navigation: null,
			submission: {
				id: 's1',
				submitted_at: '2026-07-20T10:00:00Z',
				answers: [],
				answers_deleted: answersDeleted,
				evaluation: { id: 'e1', status: 'rejected', evaluator_id: evaluatorId, score: null },
				metadata: null,
				questionnaire: { id: 'q1', name: 'Vetting' },
				user: { display_name: 'Ada Lovelace', email }
			}
		}) as unknown as PageData;
	const form = () =>
		screen.queryByRole('heading', {
			name: m['questionnaireSubmissionDetailPage.changeEvaluationTitle']()
		});
	const deletedText = () => screen.queryByText(m['guestQuestionnaire.staffAnswersDeleted']());

	it('says that the guest deleted the answers, keeps the verdict and offers no evaluation', () => {
		render(Page, { props: { data: reviewed(true) } });
		expect(deletedText()).toBeInTheDocument();
		expect(form()).not.toBeInTheDocument();
		expect(screen.getByTestId('status-badge')).toHaveTextContent('Rejected');
	});

	it('offers the evaluation while the answers exist', () => {
		render(Page, { props: { data: reviewed(false) } });
		expect(deletedText()).not.toBeInTheDocument();
		expect(form()).toBeInTheDocument();
	});

	it.each([
		['a person', 'u1', 'changeEvaluationNoteBody'],
		['the automatic review', null, 'automatedNoteBody']
	] as const)(
		'names the evaluation form only when it is there: verdict of %s',
		(_name, id, key) => {
			const note = () => screen.queryByText(m[`autoEvalRecommendation.${key}`](), { exact: false });
			const { unmount } = render(Page, { props: { data: reviewed(false, id) } });
			expect(note()).toBeInTheDocument();
			unmount();
			render(Page, { props: { data: reviewed(true, id) } });
			expect(note()).not.toBeInTheDocument();
		}
	);
});
