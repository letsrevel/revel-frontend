import { render, screen, fireEvent, waitFor } from '@testing-library/svelte';
import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';
import { toast } from 'svelte-sonner';
import { MutationObserver, QueryClient } from '@tanstack/svelte-query';
import QueryClientTestWrapper from '$lib/test-utils/QueryClientTestWrapper.svelte';
import type { EventDetailSchema, OrganizationRetrieveSchema } from '$lib/api/generated/types.gen';
import EventEditor from './EventEditor.svelte';
import { authStore } from '$lib/stores/auth.svelte';
import EventEditorReloadHarness from './EventEditorReloadHarness.test.svelte';
import { saveResourceAssociations } from './event-associations';

vi.mock('$app/navigation', () => ({ goto: vi.fn() }));
const sdk = vi.hoisted(() => ({
	eventpublicdetailsListResources: vi.fn(),
	questionnaireListOrgQuestionnaires: vi.fn(),
	eventadmincoreUpdateEvent: vi.fn(),
	eventadmincoreUpdateEventSchedule: vi.fn(),
	eventadmincoreUpdateEventFaq: vi.fn(),
	eventadmincoreUploadLogo: vi.fn(),
	eventadmincoreUploadCoverArt: vi.fn(),
	eventadmincoreDeleteLogo: vi.fn(),
	eventadmincoreDeleteCoverArt: vi.fn()
}));
vi.mock('$lib/api/generated/sdk.gen', () => sdk);
vi.mock('svelte-sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('./event-associations', () => ({
	saveResourceAssociations: vi.fn().mockResolvedValue(undefined),
	saveTagAssociations: vi.fn().mockResolvedValue([])
}));
// The stub exposes buttons that call the props the editor passes to the real sections.
vi.mock('./editor/DetailsSections.svelte', async () => ({
	default: (await import('./editor/DetailsSectionsStub.test.svelte')).default
}));
vi.mock('./TicketingStep.svelte', async () => ({
	default: (await import('$lib/test-utils/StubComponent.svelte')).default
}));
vi.mock('./listings/ListingsStep.svelte', async () => ({
	default: (await import('$lib/test-utils/StubComponent.svelte')).default
}));

const event = {
	id: 'e1',
	slug: 'party',
	name: 'Party',
	status: 'draft',
	requires_ticket: true,
	start: '2030-06-01T18:00:00Z',
	end: '2030-06-01T23:00:00Z',
	city: { id: 1, name: 'Vienna' },
	tags: []
} as unknown as EventDetailSchema;
const organization = { id: 'o1', slug: 'acme', name: 'Acme' } as OrganizationRetrieveSchema;

function mount(props: Record<string, unknown>) {
	return render(QueryClientTestWrapper, {
		props: {
			client: new QueryClient(),
			component: EventEditor,
			componentProps: {
				organization,
				existingEvent: event,
				previewHref: '/events/acme/party',
				...props
			}
		}
	});
}

beforeAll(() => {
	// jsdom has no scrollIntoView (the editor scrolls to its tabs on arrival).
	Element.prototype.scrollIntoView = vi.fn();
});

describe('EventEditor: Listings tab of a draft (#1416)', () => {
	it('shows Publish on the Listings tab when the event is a draft', () => {
		mount({ initialTab: 'listings', onPublish: vi.fn() });
		// One surface per viewport is in the DOM (the other is display:none in a browser);
		// jsdom has no CSS, so both are present.
		const publish = screen.getAllByRole('button', { name: 'Publish event' });
		expect(publish).toHaveLength(2);
		// One in the xl rail (aside), one in the bottom bar.
		expect(publish.filter((b) => b.closest('aside'))).toHaveLength(1);
		expect(publish.filter((b) => !b.closest('aside'))).toHaveLength(1);
		expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
	});

	it('disables Publish while a listing operation runs, and enables it again after', async () => {
		const client = new QueryClient();
		render(QueryClientTestWrapper, {
			props: {
				client,
				component: EventEditor,
				componentProps: {
					organization,
					existingEvent: event,
					previewHref: '/events/acme/party',
					initialTab: 'listings',
					onPublish: vi.fn()
				}
			}
		});
		const publish = () => screen.getAllByRole('button', { name: 'Publish event' });
		expect(publish().every((b) => !(b as HTMLButtonElement).disabled)).toBe(true);

		let finish: (() => void) | undefined;
		new MutationObserver(client, {
			mutationKey: ['listing-op', 'e1'],
			mutationFn: () => new Promise<void>((resolve) => (finish = resolve))
		})
			.mutate()
			.catch(() => undefined);
		await waitFor(() =>
			expect(publish().every((b) => (b as HTMLButtonElement).disabled)).toBe(true)
		);
		expect(publish()).toHaveLength(2);

		finish?.();
		await waitFor(() =>
			expect(publish().every((b) => !(b as HTMLButtonElement).disabled)).toBe(true)
		);
	});

	it('shows no Publish on the Listings tab when the event is not a draft', () => {
		mount({ initialTab: 'listings' });
		expect(screen.queryByRole('button', { name: 'Publish event' })).toBeNull();
	});
});

const saved = (etag: string, data: object = { id: 'e1' }) => ({
	data,
	error: undefined,
	response: new Response(null, { status: 200, headers: { ETag: etag } })
});
const clickSave = () => fireEvent.click(screen.getAllByRole('button', { name: 'Save' })[0]);

describe('EventEditor: saving with the ETag (#1400)', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		sdk.eventpublicdetailsListResources.mockResolvedValue({ data: { results: [] } });
		sdk.questionnaireListOrgQuestionnaires.mockResolvedValue({ data: { results: [] } });
		sdk.eventadmincoreUpdateEvent.mockResolvedValue(saved('"v2"'));
		sdk.eventadmincoreUpdateEventSchedule.mockResolvedValue(saved('"v3"', {}));
		sdk.eventadmincoreUpdateEventFaq.mockResolvedValue(saved('"v3f"', {}));
		sdk.eventadmincoreUploadLogo.mockResolvedValue(saved('"v4"'));
	});

	it('sends the ETag from the page load as If-Match', async () => {
		mount({ etag: '"v1"' });
		await clickSave();
		await waitFor(() => expect(sdk.eventadmincoreUpdateEvent).toHaveBeenCalledTimes(1));
		expect(sdk.eventadmincoreUpdateEvent.mock.calls[0][0].headers).toEqual({ 'If-Match': '"v1"' });
	});

	it('sends the ETag of an inline slug change on the next save', async () => {
		mount({ etag: '"v1"' });
		await fireEvent.click(screen.getByRole('button', { name: 'Rename slug' }));
		await clickSave();
		await waitFor(() => expect(sdk.eventadmincoreUpdateEvent).toHaveBeenCalledTimes(1));
		expect(sdk.eventadmincoreUpdateEvent.mock.calls[0][0].headers).toEqual({
			'If-Match': '"v-slug"'
		});
	});

	it('shows the reload banner on a 412, keeps the edits and does not toast success', async () => {
		sdk.eventadmincoreUpdateEvent.mockResolvedValue({
			data: undefined,
			error: { code: 'precondition_failed' },
			response: new Response(null, { status: 412 })
		});
		mount({ etag: '"v1"' });
		await fireEvent.click(screen.getByRole('button', { name: 'Pick logo' }));
		await clickSave();
		const alert = await screen.findByTestId('stale-event-bar');
		expect(alert).toHaveAttribute('role', 'alert');
		expect(alert).toHaveTextContent('Reload');
		expect(toast.success).not.toHaveBeenCalled();
		expect(sdk.eventadmincoreUpdateEventSchedule).not.toHaveBeenCalled();
		// The picked logo is still pending: the edits were kept and nothing counts as saved.
		expect(sdk.eventadmincoreUploadLogo).not.toHaveBeenCalled();
		expect(screen.getAllByText('Unsaved changes').length).toBeGreaterThan(0);
	});

	it('uploads a picked logo once over two saves', async () => {
		mount({ etag: '"v1"' });
		await fireEvent.click(screen.getByRole('button', { name: 'Pick logo' }));
		await clickSave();
		await waitFor(() => expect(toast.success).toHaveBeenCalledTimes(1));
		await clickSave();
		await waitFor(() => expect(toast.success).toHaveBeenCalledTimes(2));
		expect(sdk.eventadmincoreUploadLogo).toHaveBeenCalledTimes(1);
	});

	it('keeps a logo picked during the upload pending and dirty', async () => {
		sdk.eventadmincoreUploadLogo.mockImplementation(async () => {
			// The organizer picks another logo while the first one uploads.
			await fireEvent.click(screen.getByRole('button', { name: 'Pick other logo' }));
			return saved('"v4"');
		});
		mount({ etag: '"v1"' });
		await fireEvent.click(screen.getByRole('button', { name: 'Pick logo' }));
		await clickSave();
		await waitFor(() => expect(toast.success).toHaveBeenCalledTimes(1));
		expect(screen.getAllByText('Unsaved changes').length).toBeGreaterThan(0);
		await clickSave();
		await waitFor(() => expect(sdk.eventadmincoreUploadLogo).toHaveBeenCalledTimes(2));
	});
});

describe('EventEditor: the saved baseline is what was sent (#1400)', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		sdk.eventpublicdetailsListResources.mockResolvedValue({ data: { results: [] } });
		sdk.questionnaireListOrgQuestionnaires.mockResolvedValue({ data: { results: [] } });
		sdk.eventadmincoreUpdateEvent.mockResolvedValue(saved('"v2"'));
		sdk.eventadmincoreUpdateEventSchedule.mockResolvedValue(saved('"v3"', {}));
		sdk.eventadmincoreUpdateEventFaq.mockResolvedValue(saved('"v3f"', {}));
		sdk.eventadmincoreUploadLogo.mockResolvedValue(saved('"v4"'));
		sdk.eventadmincoreDeleteLogo.mockResolvedValue(saved('"v4"'));
	});

	it('ends clean after a normal save', async () => {
		mount({ etag: '"v1"' });
		await clickSave();
		await waitFor(() => expect(toast.success).toHaveBeenCalledTimes(1));
		expect(screen.getAllByText('All changes saved').length).toBeGreaterThan(0);
	});

	it('keeps a field edited during the save unsaved', async () => {
		sdk.eventadmincoreUpdateEvent.mockImplementation(async () => {
			await fireEvent.click(screen.getByRole('button', { name: 'Edit name' }));
			return saved('"v2"');
		});
		mount({ etag: '"v1"' });
		await clickSave();
		await waitFor(() => expect(toast.success).toHaveBeenCalledTimes(1));
		expect(screen.getAllByText('Unsaved changes').length).toBeGreaterThan(0);
	});

	it('keeps a delete-logo flag set during the save unsaved', async () => {
		// The delete step runs after the update, so flag it during the last step (the schedule).
		sdk.eventadmincoreUpdateEventSchedule.mockImplementation(async () => {
			await fireEvent.click(screen.getByRole('button', { name: 'Flag logo delete' }));
			return saved('"v3"', {});
		});
		mount({ etag: '"v1"' });
		await clickSave();
		await waitFor(() => expect(toast.success).toHaveBeenCalledTimes(1));
		expect(screen.getAllByText('Unsaved changes').length).toBeGreaterThan(0);
	});

	it('keeps a resource toggled during the save unsaved', async () => {
		sdk.eventadmincoreUpdateEvent.mockImplementation(async () => {
			await fireEvent.click(screen.getByRole('button', { name: 'Select resource' }));
			return saved('"v2"');
		});
		mount({ etag: '"v1"' });
		await clickSave();
		await waitFor(() => expect(toast.success).toHaveBeenCalledTimes(1));
		expect(screen.getAllByText('Unsaved changes').length).toBeGreaterThan(0);
	});
});

describe('EventEditor: inline slug change and Save (#1400)', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		sdk.eventpublicdetailsListResources.mockResolvedValue({ data: { results: [] } });
		sdk.questionnaireListOrgQuestionnaires.mockResolvedValue({ data: { results: [] } });
		sdk.eventadmincoreUpdateEvent.mockResolvedValue(saved('"v2"'));
		sdk.eventadmincoreUpdateEventSchedule.mockResolvedValue(saved('"v3"', {}));
		sdk.eventadmincoreUpdateEventFaq.mockResolvedValue(saved('"v3f"', {}));
	});

	it('passes the held ETag to the sections and shows the notice on a slug conflict', async () => {
		mount({ etag: '"v1"' });
		expect(screen.getByTestId('held-etag')).toHaveTextContent('"v1"');
		await fireEvent.click(screen.getByRole('button', { name: 'Slug conflict' }));
		expect(await screen.findByTestId('stale-event-bar')).toBeInTheDocument();
	});

	it('does not save while a slug change is pending, and disables the save buttons', async () => {
		mount({ etag: '"v1"' });
		await fireEvent.click(screen.getByRole('button', { name: 'Slug pending' }));
		for (const b of screen.getAllByRole('button', { name: 'Save' })) expect(b).toBeDisabled();
		await clickSave();
		expect(sdk.eventadmincoreUpdateEvent).not.toHaveBeenCalled();
	});

	it('disables the sections while a slug change runs, so a second one cannot start', async () => {
		mount({ etag: '"v1"' });
		expect(screen.getByTestId('sections-disabled')).toHaveTextContent('enabled');
		await fireEvent.click(screen.getByRole('button', { name: 'Slug pending' }));
		expect(screen.getByTestId('sections-disabled')).toHaveTextContent('disabled');
	});

	it('disables the sections while a save runs', async () => {
		let release!: (v: unknown) => void;
		sdk.eventadmincoreUpdateEvent.mockReturnValue(new Promise((r) => (release = r)));
		mount({ etag: '"v1"' });
		await clickSave();
		await waitFor(() =>
			expect(screen.getByTestId('sections-disabled')).toHaveTextContent('disabled')
		);
		release(saved('"v2"'));
		await waitFor(() => expect(toast.success).toHaveBeenCalled());
	});
});

describe('EventEditor: resource hydration (#1470)', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		sdk.eventpublicdetailsListResources.mockResolvedValue({ data: { results: [] } });
		sdk.questionnaireListOrgQuestionnaires.mockResolvedValue({ data: { results: [] } });
	});

	it('loads resources once per event id; a data reload refreshes only the questionnaires', async () => {
		authStore.setAccessToken('token-1');
		try {
			render(QueryClientTestWrapper, {
				props: {
					client: new QueryClient(),
					component: EventEditorReloadHarness,
					componentProps: { event, organization }
				}
			});
			await waitFor(() => expect(sdk.eventpublicdetailsListResources).toHaveBeenCalledTimes(1));
			expect(sdk.questionnaireListOrgQuestionnaires).toHaveBeenCalledTimes(1);

			// A data reload (e.g. after the organization was widened) hands over new event and
			// organization objects with the same ids: unsaved resource picks must survive it,
			// while the server-saved questionnaire list follows the reload.
			await fireEvent.click(screen.getByRole('button', { name: 'reload-data' }));
			await waitFor(() => expect(sdk.questionnaireListOrgQuestionnaires).toHaveBeenCalledTimes(2));
			// A token refresh reloads neither.
			authStore.setAccessToken('token-2');
			await new Promise((r) => setTimeout(r, 20));
			expect(sdk.eventpublicdetailsListResources).toHaveBeenCalledTimes(1);
			expect(sdk.questionnaireListOrgQuestionnaires).toHaveBeenCalledTimes(2);
		} finally {
			authStore.resetForSwap();
		}
	});
	it('retries a failed resource load on the next reload, then stops once it loaded', async () => {
		authStore.setAccessToken('token-1');
		sdk.eventpublicdetailsListResources
			.mockResolvedValueOnce({ data: undefined, error: { detail: 'unavailable' } })
			.mockResolvedValue({ data: { results: [{ id: 'r1' }] } });
		try {
			render(QueryClientTestWrapper, {
				props: {
					client: new QueryClient(),
					component: EventEditorReloadHarness,
					componentProps: { event, organization }
				}
			});
			await waitFor(() => expect(sdk.eventpublicdetailsListResources).toHaveBeenCalledTimes(1));
			const reload = () => fireEvent.click(screen.getByRole('button', { name: 'reload-data' }));
			await reload();
			await waitFor(() => expect(sdk.eventpublicdetailsListResources).toHaveBeenCalledTimes(2));
			await new Promise((r) => setTimeout(r, 20));
			await reload();
			await new Promise((r) => setTimeout(r, 20));
			expect(sdk.eventpublicdetailsListResources).toHaveBeenCalledTimes(2);
		} finally {
			authStore.resetForSwap();
		}
	});

	it('keeps a pick made after a failed load as unsaved when the retry loads', async () => {
		authStore.setAccessToken('token-1');
		sdk.eventpublicdetailsListResources
			.mockResolvedValueOnce({ data: undefined, error: { detail: 'unavailable' } })
			.mockResolvedValue({ data: { results: [{ id: 'r1' }] } });
		try {
			render(QueryClientTestWrapper, {
				props: {
					client: new QueryClient(),
					component: EventEditorReloadHarness,
					componentProps: { event, organization }
				}
			});
			await waitFor(() => expect(sdk.eventpublicdetailsListResources).toHaveBeenCalledTimes(1));
			await fireEvent.click(screen.getByRole('button', { name: 'Add resource r2' }));
			await fireEvent.click(screen.getByRole('button', { name: 'reload-data' }));
			await waitFor(() => expect(screen.getByTestId('stub-resources')).toHaveTextContent('r1,r2'));
			expect(screen.getAllByText('Unsaved changes').length).toBeGreaterThan(0);
		} finally {
			authStore.resetForSwap();
		}
	});

	it('drops a resource reply that lands during a save and loads again after it', async () => {
		authStore.setAccessToken('token-1');
		let resolveRetry!: (v: unknown) => void;
		sdk.eventpublicdetailsListResources
			.mockResolvedValueOnce({ data: undefined, error: { detail: 'unavailable' } })
			.mockReturnValueOnce(new Promise((r) => (resolveRetry = r)))
			.mockResolvedValue({ data: { results: [{ id: 'r1' }, { id: 'r2' }] } });
		sdk.eventadmincoreUpdateEvent.mockImplementation(async () => {
			// The slow retry answers while the save runs: it must not change the saved state.
			resolveRetry({ data: { results: [{ id: 'r1' }] } });
			await new Promise((r) => setTimeout(r, 20));
			return saved('"v2"');
		});
		sdk.eventadmincoreUpdateEventSchedule.mockResolvedValue(saved('"v3"', {}));
		sdk.eventadmincoreUpdateEventFaq.mockResolvedValue(saved('"v3f"', {}));
		try {
			render(QueryClientTestWrapper, {
				props: {
					client: new QueryClient(),
					component: EventEditorReloadHarness,
					componentProps: { event, organization }
				}
			});
			await waitFor(() => expect(sdk.eventpublicdetailsListResources).toHaveBeenCalledTimes(1));
			await fireEvent.click(screen.getByRole('button', { name: 'Add resource r2' }));
			await fireEvent.click(screen.getByRole('button', { name: 'reload-data' }));
			await waitFor(() => expect(sdk.eventpublicdetailsListResources).toHaveBeenCalledTimes(2));
			await clickSave();
			await waitFor(() => expect(toast.success).toHaveBeenCalledTimes(1));
			// No server id the user did not remove is unlinked.
			expect(vi.mocked(saveResourceAssociations).mock.calls[0][0]).toMatchObject({
				selectedResourceIds: ['r2'],
				initialResourceIds: []
			});
			await waitFor(() => expect(screen.getByTestId('stub-resources')).toHaveTextContent('r1,r2'));
			expect(screen.queryAllByText('Unsaved changes')).toHaveLength(0);
		} finally {
			authStore.resetForSwap();
		}
	});

	it('keeps the newest questionnaire list when replies arrive out of order', async () => {
		authStore.setAccessToken('token-1');
		const deferred = () => {
			let resolve!: (v: unknown) => void;
			const promise = new Promise((r) => (resolve = r));
			return { promise, resolve };
		};
		const older = deferred();
		const newer = deferred();
		sdk.questionnaireListOrgQuestionnaires
			.mockResolvedValueOnce({ data: { results: [{ id: 'q0' }] } })
			.mockReturnValueOnce(older.promise)
			.mockReturnValueOnce(newer.promise);
		try {
			render(QueryClientTestWrapper, {
				props: {
					client: new QueryClient(),
					component: EventEditorReloadHarness,
					componentProps: { event, organization }
				}
			});
			const list = () => screen.getByTestId('stub-questionnaires').textContent;
			await waitFor(() => expect(list()).toBe('q0'));
			await fireEvent.click(screen.getByRole('button', { name: 'reload-data' }));
			await fireEvent.click(screen.getByRole('button', { name: 'reload-data' }));
			await waitFor(() => expect(sdk.questionnaireListOrgQuestionnaires).toHaveBeenCalledTimes(3));
			newer.resolve({ data: { results: [{ id: 'new' }] } });
			await waitFor(() => expect(list()).toBe('new'));
			older.resolve({ data: { results: [{ id: 'old' }] } });
			await new Promise((r) => setTimeout(r, 20));
			expect(list()).toBe('new');
		} finally {
			authStore.resetForSwap();
		}
	});
});

describe('EventEditor: series questionnaires (#1330)', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		sdk.eventpublicdetailsListResources.mockResolvedValue({ data: { results: [] } });
		sdk.questionnaireListOrgQuestionnaires.mockImplementation(async ({ query }) => ({
			data: { results: [{ id: query.event_series_id ? `q-${query.event_series_id}` : 'q-event' }] }
		}));
	});

	it('passes the series list apart from the event list and follows the picked series', async () => {
		authStore.setAccessToken('token-1');
		try {
			mount({ existingEvent: { ...event, event_series: { id: 's1' } } });
			const list = (id: string) => screen.getByTestId(id).textContent?.trim();
			await waitFor(() => expect(list('stub-series-questionnaires')).toBe('q-s1'));
			expect(list('stub-questionnaires')).toBe('q-event');
			expect(list('stub-questionnaires-ready')).toBe('true');
			expect(sdk.questionnaireListOrgQuestionnaires).toHaveBeenCalledTimes(2);

			// An unrelated form edit sends no request.
			await fireEvent.click(screen.getByRole('button', { name: 'Edit name' }));
			await new Promise((r) => setTimeout(r, 20));
			expect(sdk.questionnaireListOrgQuestionnaires).toHaveBeenCalledTimes(2);

			await fireEvent.click(screen.getByRole('button', { name: 'Pick series' }));
			await waitFor(() => expect(list('stub-series-questionnaires')).toBe('q-s2'));
			// Only the series request ran again.
			expect(sdk.questionnaireListOrgQuestionnaires).toHaveBeenCalledTimes(3);

			await fireEvent.click(screen.getByRole('button', { name: 'Clear series' }));
			expect(list('stub-series-questionnaires')).toBe('');
			expect(list('stub-questionnaires')).toBe('q-event');
		} finally {
			authStore.resetForSwap();
		}
	});
});

describe('EventEditor: check-in opening survives an untouched save (be#1996)', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		sdk.eventpublicdetailsListResources.mockResolvedValue({ data: { results: [] } });
		sdk.questionnaireListOrgQuestionnaires.mockResolvedValue({ data: { results: [] } });
		sdk.eventadmincoreUpdateEvent.mockResolvedValue(saved('"v2"'));
		sdk.eventadmincoreUpdateEventSchedule.mockResolvedValue(saved('"v3"', {}));
		sdk.eventadmincoreUpdateEventFaq.mockResolvedValue(saved('"v3f"', {}));
	});

	async function savedBody(extra: Partial<EventDetailSchema>) {
		mount({ existingEvent: { ...event, ...extra } });
		await clickSave();
		await waitFor(() => expect(sdk.eventadmincoreUpdateEvent).toHaveBeenCalledTimes(1));
		return sdk.eventadmincoreUpdateEvent.mock.calls[0][0].body;
	}

	it('sends the stored lead unchanged', async () => {
		const body = await savedBody({ check_in_lead_minutes: 45, check_in_starts_at: null });
		expect(body.check_in_lead_minutes).toBe(45);
		expect(body.check_in_starts_at).toBeNull();
	});

	it('sends the stored exact time (same instant) with its lead', async () => {
		const exact = '2030-06-01T16:15:00Z';
		const body = await savedBody({ check_in_lead_minutes: 45, check_in_starts_at: exact });
		expect(new Date(body.check_in_starts_at).getTime()).toBe(new Date(exact).getTime());
		expect(body.check_in_lead_minutes).toBe(45);
	});
});
