import { render, screen, waitFor } from '@testing-library/svelte';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { QueryClient } from '@tanstack/svelte-query';
import QueryClientTestWrapper from '$lib/test-utils/QueryClientTestWrapper.svelte';
import {
	eventadmincoreCancellationRefundPreview,
	eventintegrationsListListings,
	eventpublicdetailsGetEvent,
	questionnaireListOrgQuestionnaires
} from '$lib/api/generated/sdk.gen';
import CancelEventDialog from '../CancelEventDialog.svelte';
import CancelOccurrenceDialog from '$lib/components/event-series/admin/CancelOccurrenceDialog.svelte';
import PublishOccurrenceDialog from '$lib/components/event-series/admin/PublishOccurrenceDialog.svelte';
import EventQuestionnaireAssignmentModal from '../EventQuestionnaireAssignmentModal.svelte';
import AttendanceCheckboxes from '../editor/sections/AttendanceCheckboxes.svelte';
import AccessSection from '../editor/sections/AccessSection.svelte';

vi.mock('$lib/api/generated/sdk.gen', async (importOriginal) => ({
	...(await importOriginal<typeof import('$lib/api/generated/sdk.gen')>()),
	eventadmincoreCancellationRefundPreview: vi.fn(),
	eventintegrationsListListings: vi.fn(),
	eventpublicdetailsGetEvent: vi.fn(),
	questionnaireListOrgQuestionnaires: vi.fn()
}));
vi.mock('$app/navigation', () => ({ invalidateAll: vi.fn(), goto: vi.fn() }));

const TEXT = /stops the ticket sales on Eventbrite/;

function questionnaire(id: string, questionnaire_type = 'admission') {
	return {
		id,
		questionnaire_type,
		questionnaire: { id, name: id, status: 'published' }
	};
}

function mount(component: unknown, componentProps: Record<string, unknown>) {
	return render(QueryClientTestWrapper, {
		props: { client: new QueryClient(), component: component as never, componentProps }
	});
}

const sleep = () => new Promise((r) => setTimeout(r, 50));

beforeEach(() => {
	vi.clearAllMocks();
	vi.mocked(eventintegrationsListListings).mockResolvedValue({
		data: [
			{
				provider: 'eventbrite',
				display_name: 'Eventbrite',
				connection_status: 'active',
				link: { remote_status: 'live', sync_state: 'in_sync' }
			}
		]
	} as never);
	vi.mocked(eventadmincoreCancellationRefundPreview).mockResolvedValue({ error: {} } as never);
	vi.mocked(eventpublicdetailsGetEvent).mockResolvedValue({ data: { checkboxes: [] } } as never);
});

describe('CancelEventDialog sale warning', () => {
	const props = { open: true, eventId: 'e1' };

	it('warns when a listing is live', async () => {
		mount(CancelEventDialog, props);
		expect(await screen.findByText(TEXT)).toBeInTheDocument();
		expect(screen.getByText('The sale on Eventbrite stops')).toBeInTheDocument();
	});

	it('does not warn in retry mode', async () => {
		mount(CancelEventDialog, { ...props, retryRefunds: true });
		await sleep();
		expect(screen.queryByText(TEXT)).toBeNull();
	});

	it('does not warn when the listing request fails', async () => {
		vi.mocked(eventintegrationsListListings).mockResolvedValue({ error: {} } as never);
		mount(CancelEventDialog, props);
		await sleep();
		expect(screen.queryByText(TEXT)).toBeNull();
	});
});

describe('CancelOccurrenceDialog sale warning', () => {
	const start = '2027-03-01T18:00:00Z';
	const props = {
		open: true,
		series: { id: 's1' },
		organizationSlug: 'acme',
		accessToken: 'token',
		occurrences: [{ id: 'e7', start, status: 'open' }],
		onClose: vi.fn()
	};

	it('asks for the listings of the chosen occurrence and warns', async () => {
		mount(CancelOccurrenceDialog, { ...props, initialDate: start });
		expect(await screen.findByText(TEXT)).toBeInTheDocument();
		expect(eventintegrationsListListings).toHaveBeenCalledWith({ path: { event_id: 'e7' } });
	});

	it('does not warn before a date is chosen', async () => {
		mount(CancelOccurrenceDialog, props);
		await sleep();
		expect(eventintegrationsListListings).not.toHaveBeenCalled();
	});
});

describe('PublishOccurrenceDialog sale warning', () => {
	const event = {
		id: 'e8',
		status: 'draft',
		event_type: 'public',
		start: '2027-03-01T18:00:00Z',
		organization: { id: 'o1' },
		event_series: { id: 's1' }
	};
	const props = {
		open: true,
		organizationSlug: 'acme',
		seriesId: 's1',
		accessToken: 'token',
		onClose: vi.fn()
	};

	/** Only the request for the series finds a questionnaire. */
	const seriesHas = (list: unknown[]) =>
		vi.mocked(questionnaireListOrgQuestionnaires).mockImplementation(((options: {
			query: { event_series_id?: string };
		}) =>
			Promise.resolve({
				data: { results: options.query.event_series_id === 's1' ? list : [] }
			})) as never);

	beforeEach(() => {
		seriesHas([]);
	});

	it('warns when a questionnaire of the series screens the public draft', async () => {
		seriesHas([questionnaire('adm')]);
		mount(PublishOccurrenceDialog, { ...props, event: { ...event, visibility: 'public' } });
		expect(await screen.findByText(TEXT)).toBeInTheDocument();
	});

	it('warns when the public draft has a required checkbox', async () => {
		vi.mocked(eventpublicdetailsGetEvent).mockResolvedValue({
			data: { checkboxes: [{ id: 'b1', text: 'Rules', required: true }] }
		} as never);
		mount(PublishOccurrenceDialog, { ...props, event: { ...event, visibility: 'public' } });
		expect(await screen.findByText(TEXT)).toBeInTheDocument();
	});

	it('warns when the draft is hidden, and not when it is public', async () => {
		const { unmount } = mount(PublishOccurrenceDialog, {
			...props,
			event: { ...event, visibility: 'private' }
		});
		expect(await screen.findByText(TEXT)).toBeInTheDocument();
		unmount();
		mount(PublishOccurrenceDialog, { ...props, event: { ...event, visibility: 'public' } });
		await sleep();
		expect(screen.queryByText(TEXT)).toBeNull();
	});
});

describe('EventQuestionnaireAssignmentModal sale warning', () => {
	const saved = {
		status: 'open',
		event_type: 'public',
		visibility: 'public',
		hasAdmissionQuestionnaire: false
	};

	function open(selected: string, extra: Record<string, unknown> = {}) {
		const list = [questionnaire('adm'), questionnaire('fb', 'feedback')];
		vi.mocked(questionnaireListOrgQuestionnaires).mockResolvedValue({
			data: { results: list }
		} as never);
		mount(EventQuestionnaireAssignmentModal, {
			open: true,
			eventId: 'e1',
			currentlyAssigned: list.filter((q) => q.id === selected),
			organizationId: 'o1',
			organizationSlug: 'acme',
			accessToken: 'token',
			onClose: vi.fn(),
			saved,
			...extra
		});
	}

	it('warns in a status region when the selection adds an admission questionnaire', async () => {
		open('adm');
		const text = await screen.findByText(TEXT);
		expect(text.closest('[role="status"]')).not.toBeNull();
	});

	it.each([
		['a feedback questionnaire', 'fb', {}],
		['a draft event', 'adm', { saved: { ...saved, status: 'draft' } }],
		['a screened event', 'adm', { saved: { ...saved, hasAdmissionQuestionnaire: true } }]
	])('does not warn for %s', async (_name, selected, extra) => {
		open(selected, extra);
		await screen.findByText('adm');
		await sleep();
		expect(screen.queryByText(TEXT)).toBeNull();
	});
});

describe('AttendanceCheckboxes sale warning', () => {
	const savedAccess = { visibility: 'public', event_type: 'public', status: 'open' };
	const rows = (required: boolean) => ({
		checkbox_rows: [{ key: 'row-1', text: 'House rules', required }]
	});
	const props = { formData: rows(true), savedAccess, onUpdate: vi.fn(), eventId: 'e1' };

	it('warns when a new required checkbox stops the sale', async () => {
		mount(AttendanceCheckboxes, props);
		expect(await screen.findByText(TEXT)).toBeInTheDocument();
	});

	it.each([
		['an optional checkbox', { formData: rows(false) }],
		['a saved required checkbox', { savedAccess: { ...savedAccess, hasRequiredCheckbox: true } }],
		['a draft', { savedAccess: { ...savedAccess, status: 'draft' } }],
		['an unknown saved state', { savedAccess: undefined }]
	])('does not warn for %s', async (_name, extra) => {
		mount(AttendanceCheckboxes, { ...props, ...extra });
		await sleep();
		expect(screen.queryByText(TEXT)).toBeNull();
	});
});

describe('AccessSection sale warning', () => {
	const formData = { visibility: 'public', event_type: 'public' };
	const savedAccess = { ...formData, status: 'open', hasAdmissionQuestionnaire: false };

	function section(extra: Record<string, unknown>) {
		mount(AccessSection, {
			formData,
			savedAccess,
			status: 'open',
			mode: 'edit',
			ticketingLocked: true,
			onUpdate: vi.fn(),
			eventId: 'e1',
			...extra
		});
	}
	const warning = () => document.querySelector('[data-warning-id="sale-stop"]');

	it('points to the visibility field when the visibility stops the sale', async () => {
		section({ formData: { ...formData, visibility: 'private' } });
		await waitFor(() => expect(warning()).not.toBeNull());
		expect(warning()).toHaveTextContent(TEXT);
		expect(warning()?.querySelector('a')).toHaveAttribute('href', '#access-visibility');
	});

	it('points to the event type field when the type stops the sale', async () => {
		section({ formData: { ...formData, event_type: 'private' } });
		await waitFor(() => expect(warning()).not.toBeNull());
		expect(warning()?.querySelector('a')).toHaveAttribute('href', '#access-event-type');
	});

	it('warns without a fix link when a picked series screens the event', async () => {
		section({ seriesQuestionnaires: [questionnaire('adm')] });
		await waitFor(() => expect(warning()).not.toBeNull());
		expect(warning()?.querySelector('a')).toBeNull();
	});

	it.each([
		['no change', {}],
		[
			'a draft',
			{
				savedAccess: { ...savedAccess, status: 'draft' },
				formData: { ...formData, visibility: 'private' }
			}
		],
		[
			'an unknown saved state',
			{ savedAccess: undefined, formData: { ...formData, visibility: 'private' } }
		],
		[
			'a screened event',
			{
				savedAccess: { ...savedAccess, hasAdmissionQuestionnaire: true },
				formData: { ...formData, visibility: 'private' }
			}
		]
	])('does not warn for %s', async (_name, extra) => {
		section(extra);
		await sleep();
		expect(warning()).toBeNull();
	});
});
