import { render, screen } from '@testing-library/svelte';
import { describe, it, expect, vi } from 'vitest';
import type { OrganizationQuestionnaireInListSchema } from '$lib/api/generated';
import EventQuestionnaires from './EventQuestionnaires.svelte';

vi.mock('$app/navigation', () => ({ invalidateAll: vi.fn() }));

const assigned = [
	{
		id: 'oq-1',
		questionnaire_type: 'admission',
		questionnaire: { id: 'q-1', name: 'Entry check', status: 'draft' }
	}
] as unknown as OrganizationQuestionnaireInListSchema[];

function renderList(organizationSlug?: string): void {
	render(EventQuestionnaires, {
		props: {
			eventId: 'e-1',
			assignedQuestionnaires: assigned,
			organizationId: 'org-1',
			organizationSlug,
			accessToken: 'token',
			onAssignClick: vi.fn()
		}
	});
}

describe('EventQuestionnaires (#1406)', () => {
	it('links the questionnaire name to its admin page in a new tab', () => {
		renderList('acme');
		const link = screen.getByRole('link', { name: /Entry check/ });
		expect(link).toHaveAttribute('href', '/org/acme/admin/questionnaires/oq-1');
		expect(link).toHaveAttribute('target', '_blank');
		expect(link).toHaveAttribute('rel', 'noopener');
		expect(link).toHaveAccessibleName('Entry check (opens in a new tab)');
	});

	it('keeps the name as plain text without an organization slug', () => {
		renderList(undefined);
		expect(screen.getByText('Entry check')).toBeInTheDocument();
		expect(screen.queryByRole('link', { name: /Entry check/ })).toBeNull();
	});
});
