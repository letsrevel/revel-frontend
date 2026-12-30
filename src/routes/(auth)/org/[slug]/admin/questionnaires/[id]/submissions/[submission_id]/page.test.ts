import { render, screen } from '@testing-library/svelte';
import { describe, it, expect } from 'vitest';
import type { PageData } from './$types';
import Page from './+page.svelte';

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
});
