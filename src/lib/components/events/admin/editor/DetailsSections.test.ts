import { FaqDraft } from '$lib/components/faq/faq-draft.svelte';
import { render, screen, fireEvent, waitFor } from '@testing-library/svelte';
import { describe, it, expect, vi } from 'vitest';
import { QueryClient } from '@tanstack/svelte-query';
import QueryClientTestWrapper from '$lib/test-utils/QueryClientTestWrapper.svelte';
import DetailsSections from './DetailsSections.svelte';
import { eventadmincoreEditSlug } from '$lib/api/generated/sdk.gen';
import { authStore } from '$lib/stores/auth.svelte';
import type { OrganizationRetrieveSchema } from '$lib/api/generated/types.gen';

vi.mock('$lib/api/generated/sdk.gen', async (importOriginal) => ({
	...(await importOriginal<typeof import('$lib/api/generated/sdk.gen')>()),
	eventadmincoreEditSlug: vi.fn()
}));

function renderSections(
	acceptRequests: boolean,
	extra: Record<string, unknown> = {}
): (patch: Record<string, unknown>) => Promise<void> {
	const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
	const componentProps = {
		formData: {
			name: 'Members night',
			visibility: 'public',
			event_type: 'members-only',
			start: '2099-01-01T10:00:00Z'
		},
		validationErrors: {},
		mode: 'edit',
		isEditMode: true,
		ticketingLocked: true,
		onUpdate: vi.fn(),
		onUpdateImages: vi.fn(),
		eventId: 'evt-1',
		organization: {
			id: 'org-1',
			slug: 'acme',
			accept_membership_requests: acceptRequests
		} as unknown as OrganizationRetrieveSchema,
		eventSeries: [],
		questionnaires: [],
		selectedCity: null,
		selectedVenue: null,
		onCitySelect: vi.fn(),
		onVenueSelect: vi.fn(),
		selectedResourceIds: [],
		onResourcesChange: vi.fn(),
		scheduleRows: [],
		faq: new FaqDraft([]),
		disabled: false,
		...extra
	};
	const component = DetailsSections;
	const view = render(QueryClientTestWrapper, { props: { client, component, componentProps } });
	return (patch) =>
		view.rerender({ client, component, componentProps: { ...componentProps, ...patch } });
}

describe('DetailsSections organization threading (#1314 B3)', () => {
	const b3 = () => document.querySelector('[data-warning-id="B3"]');

	it('shows B3 with the organization settings link when requests are off', () => {
		renderSections(false);
		expect(b3()).toHaveTextContent('Nobody can become a member');
		const link = b3()?.querySelector('a');
		expect(link).toHaveAttribute('href', '/org/acme/admin/settings#accept_membership_requests');
	});

	it('shows no B3 when the organization accepts requests', () => {
		renderSections(true);
		expect(b3()).toBeNull();
	});
});

describe('DetailsSections series questionnaires threading (#1330)', () => {
	const b5b = () => document.querySelector('[data-warning-id="B5b"]');
	const formData = {
		visibility: 'public',
		event_type: 'public',
		start: '2099-01-01T10:00:00Z',
		can_attend_without_login: true
	};
	const seriesQuestionnaires = [
		{
			id: 'oq-1',
			questionnaire_type: 'admission',
			questionnaire: { id: 'q-1', name: 'Screening', status: 'published' }
		}
	];
	const announced = () =>
		screen.getAllByTestId('admin-warning-list-announcer').map((el) => el.textContent);

	it('warns that guests need an invitation because of the series questionnaire', () => {
		renderSections(true, { formData, seriesQuestionnaires });
		expect(b5b()).not.toBeNull();
	});

	it.each([
		[false, false],
		[true, true]
	])('ready=%s: a warning that arrives later is announced=%s', async (ready, expected) => {
		const props = { seriesQuestionnaires, questionnairesReady: ready };
		const update = renderSections(true, {
			...props,
			formData: { ...formData, can_attend_without_login: false }
		});
		await update({ formData });
		await waitFor(() => expect(b5b()).not.toBeNull());
		await new Promise((r) => setTimeout(r, 700));
		expect(announced().some((text) => text !== '')).toBe(expected);
	});
});

describe('DetailsSections ETag threading (#1400)', () => {
	it('passes the ETag of an inline slug change up through onEtag', async () => {
		vi.spyOn(authStore, 'accessToken', 'get').mockReturnValue('token');
		vi.mocked(eventadmincoreEditSlug).mockResolvedValue({
			data: { slug: 'new-slug' },
			error: undefined,
			response: new Response(null, { status: 200, headers: { ETag: '"v2"' } })
		} as never);
		const onEtag = vi.fn();
		renderSections(true, { onEtag, eventSlug: 'old-slug' });
		await fireEvent.click(screen.getByRole('button', { name: 'Edit event slug' }));
		await fireEvent.input(screen.getByRole('textbox', { name: /slug/i }), {
			target: { value: 'new-slug' }
		});
		await fireEvent.click(screen.getByRole('button', { name: 'Save slug' }));
		await waitFor(() => expect(onEtag).toHaveBeenCalledWith('"v2"'));
	});
});

describe('DetailsSections slug editor busy state (#1400)', () => {
	it('blocks the inline slug edit while the editor is disabled', () => {
		renderSections(true, { disabled: true, eventSlug: 'old-slug' });
		expect(screen.getByRole('button', { name: 'Edit event slug' })).toBeDisabled();
	});
});
