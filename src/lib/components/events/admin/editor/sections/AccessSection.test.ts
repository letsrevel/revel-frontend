import { render, screen, fireEvent, waitFor } from '@testing-library/svelte';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { QueryClient } from '@tanstack/svelte-query';
import QueryClientTestWrapper from '$lib/test-utils/QueryClientTestWrapper.svelte';
import { questionnaireListOrgQuestionnaires } from '$lib/api/generated/sdk.gen';
import type { OrganizationQuestionnaireInListSchema } from '$lib/api/generated/types.gen';
import { resetDismissedForTests } from '$lib/utils/admin-warnings/dismissed.svelte';
import AccessSection from './AccessSection.svelte';

vi.mock('$lib/api/generated/sdk.gen', async (importOriginal) => ({
	...(await importOriginal<typeof import('$lib/api/generated/sdk.gen')>()),
	questionnaireListOrgQuestionnaires: vi.fn()
}));

function questionnaire(id: string): OrganizationQuestionnaireInListSchema {
	return {
		id,
		questionnaire_type: 'admission',
		questionnaire: { id, name: id, status: 'published' }
	} as unknown as OrganizationQuestionnaireInListSchema;
}

const openGuest = {
	visibility: 'public',
	event_type: 'public',
	can_attend_without_login: true
};

function renderSection(extra: Record<string, unknown> = {}) {
	const componentProps = {
		formData: openGuest,
		mode: 'edit',
		ticketingLocked: true,
		onUpdate: vi.fn(),
		eventId: 'evt-1',
		organizationId: 'o1',
		organizationSlug: 'acme',
		accessToken: 'token',
		...extra
	};
	const client = new QueryClient();
	const view = render(QueryClientTestWrapper, {
		props: { client, component: AccessSection, componentProps }
	});
	const update = (patch: Record<string, unknown>) => {
		Object.assign(componentProps, patch);
		return view.rerender({
			client,
			component: AccessSection,
			componentProps: { ...componentProps }
		});
	};
	return { update };
}

const b5b = () => document.querySelector('[data-warning-id="B5b"]');
// The section's own list is the last one (AdmissionScreeningSection has one above it).
const announcer = () =>
	screen.getAllByTestId('admin-warning-list-announcer').slice(-1)[0] as HTMLElement;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

beforeEach(() => {
	localStorage.clear();
	resetDismissedForTests();
});

describe('AccessSection access guide (#1603)', () => {
	it.each(['create', 'edit'])('links to the guide in %s mode', (mode) => {
		renderSection({ mode });
		expect(screen.getByRole('link', { name: /Who can get in/ })).toHaveAttribute(
			'href',
			'/org/acme/admin/guides/access'
		);
	});
});

describe('AccessSection series questionnaires (#1330)', () => {
	it('shows B5b for a published admission questionnaire of the series', () => {
		renderSection({ seriesQuestionnaires: [questionnaire('q-series')] });
		expect(b5b()).not.toBeNull();
	});

	it('shows no B5b without one', () => {
		renderSection();
		expect(b5b()).toBeNull();
	});

	it('does not count the series list as assigned to the event', async () => {
		vi.mocked(questionnaireListOrgQuestionnaires).mockResolvedValue({
			data: { results: [questionnaire('q-event'), questionnaire('q-series')] }
		} as never);
		renderSection({
			questionnaires: [questionnaire('q-event')],
			seriesQuestionnaires: [questionnaire('q-series')]
		});
		await fireEvent.click(screen.getByRole('button', { name: /assign/i }));
		const box = (name: string) => screen.getByRole('checkbox', { name: new RegExp(name) });
		await waitFor(() => expect(box('q-event')).toBeChecked());
		expect(box('q-series')).not.toBeChecked();
	});

	it('does not announce a B5b that arrives with the load, but does after a later edit', async () => {
		const { update } = renderSection({ questionnairesReady: false });
		await update({
			seriesQuestionnaires: [questionnaire('q-series')],
			questionnairesReady: true
		});
		expect(b5b()).not.toBeNull();
		await sleep(700);
		expect(announcer()).toHaveTextContent('');

		await update({ formData: { ...openGuest, can_attend_without_login: false } });
		expect(b5b()).toBeNull();
		await update({ formData: openGuest });
		await waitFor(() => expect(announcer().textContent).not.toBe(''), { timeout: 2000 });
	});
});

describe('AccessSection B5b fix link (#1338)', () => {
	const gated = { ...openGuest, event_type: 'private' };

	it('links to the guest checkbox in edit mode', () => {
		renderSection({ formData: gated });
		const link = b5b()?.querySelector('a');
		expect(link).toHaveAttribute('href', '#can-attend-without-login');
	});

	it('has no fix control in create mode, where the checkbox does not exist', () => {
		renderSection({ formData: gated, mode: 'create', eventId: null });
		expect(b5b()).not.toBeNull();
		expect(b5b()?.querySelector('a, button')).toBeNull();
	});
});

describe('AccessSection guest questionnaires switch', () => {
	const settingName = /Let guests answer the questionnaires/;

	it('hides the switch while guest attendance is off', () => {
		renderSection({ formData: { ...openGuest, can_attend_without_login: false } });
		expect(screen.queryByRole('checkbox', { name: settingName })).toBeNull();
	});

	it('shows the switch under guest attendance, checked when the event has it', () => {
		renderSection({ formData: { ...openGuest, accept_guest_questionnaires: true } });
		expect(screen.getByRole('checkbox', { name: settingName })).toBeChecked();
	});

	it('saves the switch through onUpdate', async () => {
		const onUpdate = vi.fn();
		renderSection({ onUpdate });
		await fireEvent.click(screen.getByRole('checkbox', { name: settingName }));
		expect(onUpdate).toHaveBeenCalledWith({ accept_guest_questionnaires: true });
	});

	it('does not count admission questionnaires once guests may answer them', () => {
		renderSection({
			formData: { ...openGuest, accept_guest_questionnaires: true },
			seriesQuestionnaires: [questionnaire('q-series')]
		});
		expect(b5b()).toBeNull();
	});

	it('still warns for a private event when guests may answer questionnaires', () => {
		renderSection({
			formData: { ...openGuest, event_type: 'private', accept_guest_questionnaires: true }
		});
		expect(b5b()).not.toBeNull();
	});
});
