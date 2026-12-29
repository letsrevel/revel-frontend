import { render, screen, fireEvent, waitFor } from '@testing-library/svelte';
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest';
import { QueryClient } from '@tanstack/svelte-query';
import QueryClientTestWrapper from '$lib/test-utils/QueryClientTestWrapper.svelte';
import {
	eventadmincoreUpdateEvent,
	eventadmincoreUpdateEventFaq,
	eventadmincoreUpdateEventSchedule,
	eventadminticketsListTicketTiers,
	eventintegrationsListListings,
	eventpublicdetailsListResources,
	questionnaireListOrgQuestionnaires
} from '$lib/api/generated/sdk.gen';
import { authStore } from '$lib/stores/auth.svelte';
import EventEditor from './EventEditor.svelte';

// The real sections: this checks the values that the editor passes down (#1597).
vi.mock('./event-associations', () => ({
	saveResourceAssociations: vi.fn().mockResolvedValue(undefined),
	saveTagAssociations: vi.fn().mockResolvedValue([])
}));
vi.mock('$app/navigation', () => ({ goto: vi.fn(), invalidateAll: vi.fn() }));
vi.mock('$lib/api/generated/sdk.gen', async (importOriginal) => ({
	...(await importOriginal<typeof import('$lib/api/generated/sdk.gen')>()),
	eventadmincoreUpdateEvent: vi.fn(),
	eventadmincoreUpdateEventFaq: vi.fn(),
	eventadmincoreUpdateEventSchedule: vi.fn(),
	eventadminticketsListTicketTiers: vi.fn(),
	eventintegrationsListListings: vi.fn(),
	eventpublicdetailsListResources: vi.fn(),
	questionnaireListOrgQuestionnaires: vi.fn()
}));

const event = {
	id: 'e1',
	slug: 'party',
	name: 'Party',
	status: 'open',
	event_type: 'public',
	visibility: 'public',
	requires_ticket: true,
	start: '2030-06-01T18:00:00Z',
	end: '2030-06-01T23:00:00Z',
	city: { id: 1, name: 'Vienna' },
	tags: []
};

beforeAll(() => {
	Element.prototype.scrollIntoView = vi.fn();
});

beforeEach(() => {
	vi.clearAllMocks();
	// The questionnaires load only with a token.
	authStore.setAccessToken('token-1');
	vi.mocked(eventpublicdetailsListResources).mockResolvedValue({ data: { results: [] } } as never);
	vi.mocked(questionnaireListOrgQuestionnaires).mockResolvedValue({
		data: { results: [] }
	} as never);
	vi.mocked(eventintegrationsListListings).mockResolvedValue({
		data: [
			{
				provider: 'eventbrite',
				display_name: 'Eventbrite',
				connection_status: 'active',
				link: { remote_status: 'live', sync_state: 'in_sync', sync_report: [], tiers: [] }
			}
		]
	} as never);
});

afterEach(() => authStore.resetForSwap());

function mount(props: Record<string, unknown> = {}) {
	return render(QueryClientTestWrapper, {
		props: {
			client: new QueryClient(),
			component: EventEditor as never,
			componentProps: {
				organization: { id: 'o1', slug: 'acme', name: 'Acme' },
				existingEvent: event,
				...props
			}
		}
	});
}

/** One published admission questionnaire, returned only for this query. */
function screenedBy(query: Record<string, string>) {
	vi.mocked(questionnaireListOrgQuestionnaires).mockImplementation(((options: {
		query: Record<string, string>;
	}) => {
		const match = Object.entries(query).every(([key, value]) => options.query[key] === value);
		const results = match
			? [
					{
						id: 'q1',
						questionnaire_type: 'admission',
						questionnaire: { id: 'q1', name: 'Door', status: 'published' }
					}
				]
			: [];
		return Promise.resolve({ data: { results } });
	}) as never);
}

const pickInvitedOnly = async (container: HTMLElement) => {
	const radio = container.querySelector('input[name="event_type"][value="private"]');
	expect(radio).not.toBeNull();
	await fireEvent.click(radio as HTMLInputElement);
};
const series = { id: 's1', name: 'Season', slug: 'season' };

describe('EventEditor outside sale', () => {
	it('warns when an unsaved access change stops the sale, and not before', async () => {
		const { container } = mount();
		expect(screen.queryByText(/stops the ticket sales/)).toBeNull();
		await pickInvitedOnly(container);
		expect(await screen.findByText(/stops the ticket sales on Eventbrite/)).toBeInTheDocument();
	});

	it('warns when the event moves to a series with an admission questionnaire', async () => {
		screenedBy({ event_series_id: 's1' });
		const { container } = mount({ eventSeries: [series] });
		const select = [...container.querySelectorAll('select')].find((s) =>
			[...s.options].some((o) => o.value === 's1')
		);
		expect(select).toBeDefined();
		await fireEvent.change(select as HTMLSelectElement, { target: { value: 's1' } });
		expect(await screen.findByText(/stops the ticket sales on Eventbrite/)).toBeInTheDocument();
	});

	it.each([
		['its own questionnaire', { event_id: 'e1' }],
		['the questionnaire of its series', { event_series_id: 's1' }]
	])('does not warn for an event that %s already screens', async (_name, query) => {
		screenedBy(query);
		const { container } = mount({ existingEvent: { ...event, event_series: series } });
		await pickInvitedOnly(container);
		await new Promise((r) => setTimeout(r, 50));
		expect(screen.queryByText(/stops the ticket sales/)).toBeNull();
	});

	it.each<[string, unknown, unknown, string]>([
		['visibility', 'private', 'public', 'input[name="visibility"][value="public"]'],
		['event_type', 'private', 'public', 'input[name="event_type"][value="public"]'],
		['is_open_ended', true, false, ''],
		[
			'checkboxes',
			[{ id: 'b1', text: 'House rules', required: true }],
			[{ text: 'House rules', required: false }],
			'[data-row] input[type="checkbox"]'
		]
	])(
		'unblocks the push after a saved change of %s, not before',
		async (field, blocked, expected, control) => {
			const saved = { data: { id: 'e1' }, response: new Response(null, { status: 200 }) } as never;
			vi.mocked(eventadmincoreUpdateEvent).mockResolvedValue(saved);
			vi.mocked(eventadmincoreUpdateEventSchedule).mockResolvedValue(saved);
			vi.mocked(eventadmincoreUpdateEventFaq).mockResolvedValue(saved);
			vi.mocked(eventadminticketsListTicketTiers).mockResolvedValue({
				data: { results: [] }
			} as never);
			const { container } = mount({ existingEvent: { ...event, [field]: blocked } });
			const openTab = (name: string) =>
				fireEvent.click(screen.getAllByRole('button', { name: new RegExp(`^${name}`) })[0]);
			const push = () => screen.findByRole('button', { name: 'Update listing' });

			const input = control
				? container.querySelector(control)
				: screen.getByLabelText('Open-ended event (no end time)');
			await fireEvent.click(input as HTMLInputElement);
			await openTab('Listings');
			expect(await push()).toBeDisabled();

			await openTab('Event Details');
			await fireEvent.click(screen.getAllByRole('button', { name: 'Save' })[0]);
			await waitFor(() =>
				expect(screen.getAllByText('All changes saved').length).toBeGreaterThan(0)
			);
			expect(vi.mocked(eventadmincoreUpdateEvent).mock.calls[0][0].body).toMatchObject({
				[field]: expected
			});
			await openTab('Listings');
			expect(await push()).toBeEnabled();
		}
	);

	it.each(['alone', 'and the resources load after it'])(
		'unblocks the push when the event is stored but the schedule is refused, %s',
		async (when) => {
			// A pending list loads again when the save ends, and then changes the baseline.
			if (when !== 'alone')
				vi.mocked(eventpublicdetailsListResources).mockReturnValueOnce(
					new Promise(() => undefined) as never
				);
			vi.mocked(eventadmincoreUpdateEvent).mockResolvedValue({
				data: { id: 'e1' },
				response: new Response(null, { status: 200 })
			} as never);
			vi.mocked(eventadmincoreUpdateEventSchedule).mockResolvedValue({
				error: { detail: 'No.' },
				response: new Response(null, { status: 400 })
			} as never);
			vi.mocked(eventadminticketsListTicketTiers).mockResolvedValue({
				data: { results: [] }
			} as never);
			const checkboxes = [{ id: 'b1', text: 'House rules', required: true }];
			const { container } = mount({ existingEvent: { ...event, checkboxes } });
			await fireEvent.click(
				container.querySelector('[data-row] input[type="checkbox"]') as HTMLInputElement
			);
			await fireEvent.click(screen.getAllByRole('button', { name: 'Save' })[0]);
			await waitFor(() => expect(eventadmincoreUpdateEventSchedule).toHaveBeenCalled());
			await waitFor(() => expect(screen.getAllByRole('button', { name: 'Save' })[0]).toBeEnabled());
			expect(screen.queryByText('All changes saved')).toBeNull();

			await fireEvent.click(screen.getAllByRole('button', { name: /^Listings/ })[0]);
			const loads = when === 'alone' ? 1 : 2;
			await waitFor(() => expect(eventpublicdetailsListResources).toHaveBeenCalledTimes(loads));
			await new Promise((r) => setTimeout(r, 0));
			expect(await screen.findByRole('button', { name: 'Update listing' })).toBeEnabled();
		}
	);

	it('does not warn for an event that a saved required checkbox already blocks', async () => {
		const checkboxes = [{ id: 'b1', text: 'House rules', required: true }];
		const { container } = mount({ existingEvent: { ...event, checkboxes } });
		await pickInvitedOnly(container);
		await new Promise((r) => setTimeout(r, 50));
		expect(screen.queryByText(/stops the ticket sales/)).toBeNull();
	});

	it('does not warn while the questionnaires load', async () => {
		vi.mocked(questionnaireListOrgQuestionnaires).mockReturnValue(
			new Promise(() => undefined) as never
		);
		const { container } = mount();
		await pickInvitedOnly(container);
		await new Promise((r) => setTimeout(r, 50));
		expect(screen.queryByText(/stops the ticket sales/)).toBeNull();
	});

	it.each([
		['its own questionnaire', { event_id: 'e1' }],
		['the questionnaire of its series', { event_series_id: 's1' }]
	])('blocks the push of an event that %s screens', async (_name, query) => {
		screenedBy(query);
		mount({ existingEvent: { ...event, event_series: series }, initialTab: 'listings' });
		expect(
			await screen.findByText(/admission questionnaire cannot be on sale/)
		).toBeInTheDocument();
		expect(screen.getByRole('button', { name: 'Update listing' })).toBeDisabled();
	});
});
