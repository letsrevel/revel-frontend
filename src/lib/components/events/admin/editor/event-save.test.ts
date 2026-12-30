import { render } from '@testing-library/svelte';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { QueryClient } from '@tanstack/svelte-query';
import QueryClientTestWrapper from '$lib/test-utils/QueryClientTestWrapper.svelte';
import type { EventDetailSchema, OrganizationRetrieveSchema } from '$lib/api/generated/types.gen';
import EventSaveHarness from './EventSaveHarness.test.svelte';
import { toast } from 'svelte-sonner';
import { goto, invalidate } from '$app/navigation';
import { refusalMessage, type EventSave, type EventSaveContext } from './event-save.svelte';
import type { EditorFormData } from './types';
import { buildEditorSections } from './sections';
import { newCheckboxRow } from '../checkbox-draft';
import { FaqDraft } from '$lib/components/faq/faq-draft.svelte';

const sdk = vi.hoisted(() => ({
	organizationadmincoreCreateEvent: vi.fn(),
	eventadmincoreUpdateEvent: vi.fn(),
	eventadmincoreUpdateEventSchedule: vi.fn(),
	eventadmincoreUpdateEventFaq: vi.fn(),
	eventadmincoreUploadLogo: vi.fn(),
	eventadmincoreUploadCoverArt: vi.fn(),
	eventadmincoreDeleteLogo: vi.fn(),
	eventadmincoreDeleteCoverArt: vi.fn()
}));
vi.mock('$lib/api/generated/sdk.gen', () => sdk);
const associations = vi.hoisted(() => ({
	saveResourceAssociations: vi.fn(),
	saveTagAssociations: vi.fn()
}));
vi.mock('../event-associations', () => associations);
vi.mock('$app/navigation', () => ({ goto: vi.fn(), invalidate: vi.fn() }));
vi.mock('svelte-sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

beforeEach(() => {
	sdk.eventadmincoreUpdateEventFaq.mockReset();
	sdk.eventadmincoreUpdateEventFaq.mockResolvedValue({ data: {}, error: undefined });
});

function makeCtx(): EventSaveContext {
	const ctx: EventSaveContext = {
		formData: {
			name: 'Summer party',
			start: '2030-06-01T18:00',
			end: '2030-06-01T23:00',
			is_open_ended: false,
			city_id: 1,
			tags: []
		} as EditorFormData,
		eventId: 'event-1',
		isSaving: false,
		slugSaving: false,
		errorMessage: null,
		validationErrors: {},
		scheduleAttempted: false,
		scheduleValid: true,
		scheduleSessions: [],
		faq: new FaqDraft([{ question: 'Parking?', answer: 'Yes' }]),
		selectedResourceIds: [],
		initialResourceIds: [],
		etag: null,
		conflict: false,
		initialTags: [],
		logoFile: null,
		coverArtFile: null,
		deleteLogo: false,
		deleteCoverArt: false,
		showTabs: false,
		isEditMode: true,
		existingEvent: { id: 'event-1' } as EventDetailSchema,
		organization: { id: 'org-1', slug: 'acme' } as OrganizationRetrieveSchema,
		queryClient: new QueryClient(),
		orgVisibilityPrompt: {
			ask: vi.fn().mockResolvedValue(null),
			inform: vi.fn().mockResolvedValue(undefined)
		},
		captureBaseline: vi.fn(),
		onEventStored: vi.fn(),
		handleTabChange: vi.fn(),
		onImageStepSaved: (step, sent) => {
			if (step === 'deleteLogo') ctx.deleteLogo = false;
			else if (step === 'deleteCoverArt') ctx.deleteCoverArt = false;
			else if (step === 'logo') {
				if (ctx.logoFile === sent) ctx.logoFile = null;
			} else if (ctx.coverArtFile === sent) ctx.coverArtFile = null;
		}
	};
	return ctx;
}

function mountSave(ctx: EventSaveContext): EventSave {
	let api: EventSave | undefined;
	render(QueryClientTestWrapper, {
		props: {
			client: new QueryClient({ defaultOptions: { mutations: { retry: false } } }),
			component: EventSaveHarness,
			componentProps: { ctx, onReady: (a: EventSave) => (api = a) }
		}
	});
	if (!api) throw new Error('harness did not mount');
	return api;
}

const refused = (errors: Record<string, string[]>) => ({
	data: undefined,
	error: { errors },
	response: new Response(null, { status: 400 })
});

describe('event save: backend refusals are shown (#1342)', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		associations.saveResourceAssociations.mockResolvedValue(undefined);
		associations.saveTagAssociations.mockResolvedValue([]);
		sdk.eventadmincoreUpdateEventSchedule.mockResolvedValue({ data: {}, error: undefined });
	});

	it('shows an event_type refusal instead of the generic update error', async () => {
		sdk.eventadmincoreUpdateEvent.mockResolvedValue(
			refused({ event_type: ['A series pass covers this event: the type cannot be stricter.'] })
		);
		const ctx = makeCtx();
		await mountSave(ctx).handleSave(false);

		expect(ctx.errorMessage).toBe('A series pass covers this event: the type cannot be stricter.');
		expect(ctx.errorMessage).not.toBe('Failed to update event');
		expect(ctx.errorMessage).not.toBe('Failed to save event details. Please try again.');
		expect(sdk.eventadmincoreUpdateEventSchedule).not.toHaveBeenCalled();
	});

	it('shows an event_series refusal instead of the generic update error', async () => {
		sdk.eventadmincoreUpdateEvent.mockResolvedValue(
			refused({ event_series: ['A series pass covers this event: it cannot change series.'] })
		);
		const ctx = makeCtx();
		await mountSave(ctx).handleSave(false);

		expect(ctx.errorMessage).toBe('A series pass covers this event: it cannot change series.');
	});

	it('shows the schedule error when the schedule save is refused', async () => {
		sdk.eventadmincoreUpdateEvent.mockResolvedValue({ data: { id: 'event-1' }, error: undefined });
		sdk.eventadmincoreUpdateEventSchedule.mockResolvedValue({
			data: undefined,
			error: { errors: { sessions: ['Session 1: duration must be positive.'] } }
		});
		const ctx = makeCtx();
		await mountSave(ctx).handleSave(false);

		expect(ctx.errorMessage).toBe('Session 1: duration must be positive.');
	});
});

describe('refusalMessage', () => {
	it('prefers field errors, then any backend message, then the fallback', () => {
		expect(refusalMessage({ errors: { name: ['Too short.'] } }, 'x')).toBe('Too short.');
		expect(refusalMessage({ detail: 'Not allowed.' }, 'x')).toBe('Not allowed.');
		expect(refusalMessage(undefined, 'fallback')).toBe('fallback');
	});
});

describe('event save: tags added during the save', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		associations.saveResourceAssociations.mockResolvedValue(undefined);
		associations.saveTagAssociations.mockResolvedValue([]);
		sdk.eventadmincoreUpdateEventSchedule.mockResolvedValue({ data: {}, error: undefined });
	});

	it('saves the tags as they are after the event update, not before', async () => {
		const ctx = makeCtx();
		sdk.eventadmincoreUpdateEvent.mockImplementation(async () => {
			// The organizer adds a tag while the PUT is in flight (the form object is replaced).
			(ctx as { formData: EditorFormData }).formData = { ...ctx.formData, tags: ['late'] };
			return { data: { id: 'event-1' }, error: undefined };
		});
		await mountSave(ctx).handleSave(false);

		expect(associations.saveTagAssociations).toHaveBeenCalledWith(
			expect.objectContaining({ currentTags: ['late'] })
		);
	});
});

const withEtag = (
	etag: string | null,
	status = 200,
	data: object | undefined = { id: 'event-1' }
) => ({
	data,
	error: undefined,
	response: new Response(null, { status, headers: etag ? { ETag: etag } : {} })
});
const stale = () => ({
	data: undefined,
	error: { code: 'precondition_failed' },
	response: new Response(null, { status: 412 })
});

describe('event save: ETag / If-Match (#1400)', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		associations.saveResourceAssociations.mockResolvedValue(undefined);
		associations.saveTagAssociations.mockResolvedValue([]);
	});

	it('sends the seeded ETag, then the ETag of the previous response', async () => {
		sdk.eventadmincoreUpdateEvent
			.mockResolvedValueOnce(withEtag('"v2"'))
			.mockResolvedValueOnce(withEtag('"v5"'));
		sdk.eventadmincoreUpdateEventSchedule
			.mockResolvedValueOnce(withEtag('"v3"', 200, {}))
			.mockResolvedValueOnce(withEtag('"v6"', 200, {}));
		sdk.eventadmincoreUpdateEventFaq
			.mockResolvedValueOnce(withEtag('"v4"', 200, {}))
			.mockResolvedValueOnce(withEtag('"v7"', 200, {}));
		const ctx = makeCtx();
		ctx.etag = '"v1"';
		const api = mountSave(ctx);

		await api.handleSave(false);
		expect(sdk.eventadmincoreUpdateEvent.mock.calls[0][0].headers).toEqual({ 'If-Match': '"v1"' });
		expect(sdk.eventadmincoreUpdateEventSchedule.mock.calls[0][0].headers).toEqual({
			'If-Match': '"v2"'
		});
		expect(sdk.eventadmincoreUpdateEventFaq.mock.calls[0][0].headers).toEqual({
			'If-Match': '"v3"'
		});
		expect(ctx.etag).toBe('"v4"');

		await api.handleSave(false);
		expect(sdk.eventadmincoreUpdateEvent.mock.calls[1][0].headers).toEqual({ 'If-Match': '"v4"' });
		expect(sdk.eventadmincoreUpdateEventSchedule.mock.calls[1][0].headers).toEqual({
			'If-Match': '"v5"'
		});
		expect(sdk.eventadmincoreUpdateEventFaq.mock.calls[1][0].headers).toEqual({
			'If-Match': '"v6"'
		});
	});

	it('sends no If-Match when no ETag is known', async () => {
		sdk.eventadmincoreUpdateEvent.mockResolvedValue(withEtag(null));
		sdk.eventadmincoreUpdateEventSchedule.mockResolvedValue(withEtag(null, 200, {}));
		await mountSave(makeCtx()).handleSave(false);
		expect(sdk.eventadmincoreUpdateEvent.mock.calls[0][0].headers).toBeUndefined();
		expect(sdk.eventadmincoreUpdateEventSchedule.mock.calls[0][0].headers).toBeUndefined();
		expect(sdk.eventadmincoreUpdateEventFaq.mock.calls[0][0].headers).toBeUndefined();
	});

	it('create never sends If-Match', async () => {
		sdk.organizationadmincoreCreateEvent.mockResolvedValue(withEtag('"v1"'));
		const ctx = makeCtx();
		ctx.eventId = null;
		ctx.etag = '"stale"';
		await mountSave(ctx).handleCreateEvent();
		expect(sdk.organizationadmincoreCreateEvent).toHaveBeenCalledTimes(1);
		expect(JSON.stringify(sdk.organizationadmincoreCreateEvent.mock.calls[0][0])).not.toContain(
			'If-Match'
		);
	});

	it.each([
		['the event update', 'update'],
		['the schedule', 'schedule']
	])('a 412 on %s shows the conflict and keeps the edits', async (_label, where) => {
		if (where === 'update') {
			sdk.eventadmincoreUpdateEvent.mockResolvedValue(stale());
		} else {
			sdk.eventadmincoreUpdateEvent.mockResolvedValue(withEtag('"v2"'));
			sdk.eventadmincoreUpdateEventSchedule.mockResolvedValue(stale());
		}
		const ctx = makeCtx();
		ctx.etag = '"v1"';
		const formBefore = ctx.formData;
		await mountSave(ctx).handleSave(false);

		expect(ctx.conflict).toBe(true);
		expect(ctx.errorMessage).toBeNull();
		expect(toast.success).not.toHaveBeenCalled();
		expect(ctx.captureBaseline).not.toHaveBeenCalled();
		expect(ctx.formData).toBe(formBefore);
		expect(ctx.isSaving).toBe(false);
	});

	it('a 412 on the FAQ sets the conflict and keeps the edits', async () => {
		sdk.eventadmincoreUpdateEvent.mockResolvedValue(withEtag('"v2"'));
		sdk.eventadmincoreUpdateEventSchedule.mockResolvedValue(withEtag('"v3"', 200, {}));
		sdk.eventadmincoreUpdateEventFaq.mockResolvedValue(stale());
		const ctx = makeCtx();
		await mountSave(ctx).handleSave(false);

		expect(ctx.conflict).toBe(true);
		expect(ctx.errorMessage).toBeNull();
		expect(toast.success).not.toHaveBeenCalled();
		expect(ctx.captureBaseline).not.toHaveBeenCalled();
		expect(ctx.faq.rows).toHaveLength(1);
	});

	it('a later successful save clears the conflict', async () => {
		sdk.eventadmincoreUpdateEvent
			.mockResolvedValueOnce(stale())
			.mockResolvedValueOnce(withEtag('"v2"'));
		sdk.eventadmincoreUpdateEventSchedule.mockResolvedValue(withEtag('"v3"', 200, {}));
		const ctx = makeCtx();
		const api = mountSave(ctx);
		await api.handleSave(false);
		expect(ctx.conflict).toBe(true);
		await api.handleSave(false);
		expect(ctx.conflict).toBe(false);
		expect(toast.success).toHaveBeenCalledOnce();
	});
});

describe('event save: refused steps and saved state (#1415)', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		associations.saveResourceAssociations.mockResolvedValue(undefined);
		associations.saveTagAssociations.mockResolvedValue([]);
		sdk.eventadmincoreUpdateEvent.mockResolvedValue(withEtag('"v2"'));
		sdk.eventadmincoreUpdateEventSchedule.mockResolvedValue(withEtag('"v9"', 200, {}));
	});

	it('shows the reason of a refused upload, with no success toast, and does not repeat the upload', async () => {
		const file = new File(['x'], 'logo.png', { type: 'image/png' });
		const cover = new File(['y'], 'cover.png', { type: 'image/png' });
		sdk.eventadmincoreUploadLogo.mockResolvedValue(withEtag('"v3"', 200, { id: 'event-1' }));
		sdk.eventadmincoreUploadCoverArt
			.mockResolvedValueOnce({
				data: undefined,
				error: { errors: { cover_art: ['Image is too large.'] } },
				response: new Response(null, { status: 400 })
			})
			.mockResolvedValueOnce(withEtag('"v4"', 200, { id: 'event-1' }));
		const ctx = makeCtx();
		ctx.logoFile = file;
		ctx.coverArtFile = cover;
		const api = mountSave(ctx);

		await api.handleSave(false);
		expect(ctx.errorMessage).toBe('Image is too large.');
		expect(toast.success).not.toHaveBeenCalled();
		expect(ctx.logoFile).toBeNull(); // saved before the refusal
		expect(ctx.coverArtFile).toBe(cover);

		await api.handleSave(false);
		expect(sdk.eventadmincoreUploadLogo).toHaveBeenCalledTimes(1);
		expect(sdk.eventadmincoreUploadCoverArt).toHaveBeenCalledTimes(2);
	});

	it('does not delete twice after a later step was refused', async () => {
		sdk.eventadmincoreDeleteLogo.mockResolvedValue(withEtag('"v3"', 200, {}));
		associations.saveTagAssociations
			.mockRejectedValueOnce(new (await import('./save-errors')).SaveStepError('Tag refused.'))
			.mockResolvedValueOnce([]);
		const ctx = makeCtx();
		ctx.deleteLogo = true;
		const api = mountSave(ctx);

		await api.handleSave(false);
		expect(ctx.errorMessage).toBe('Tag refused.');
		await api.handleSave(false);
		expect(sdk.eventadmincoreDeleteLogo).toHaveBeenCalledTimes(1);
	});

	it('records the tags that were added when the removal was refused', async () => {
		const { SaveStepError } = await import('./save-errors');
		associations.saveTagAssociations.mockRejectedValueOnce(
			new SaveStepError('No.', { savedTags: ['a', 'b'] })
		);
		const ctx = makeCtx();
		await mountSave(ctx).handleSave(false);
		expect(ctx.initialTags).toEqual(['a', 'b']);
		expect(ctx.errorMessage).toBe('No.');
		expect(toast.success).not.toHaveBeenCalled();
	});

	it('records the saved resources as the new saved state', async () => {
		const ctx = makeCtx();
		(ctx as { selectedResourceIds: string[] }).selectedResourceIds = ['r1', 'r2'];
		await mountSave(ctx).handleSave(false);
		expect(ctx.initialResourceIds).toEqual(['r1', 'r2']);
	});

	it('keeps a file picked during the upload as pending', async () => {
		const first = new File(['x'], 'first.png', { type: 'image/png' });
		const second = new File(['z'], 'second.png', { type: 'image/png' });
		const ctx = makeCtx();
		ctx.logoFile = first;
		sdk.eventadmincoreUploadLogo.mockImplementation(async () => {
			// The organizer picks another logo while the upload is in flight.
			ctx.logoFile = second;
			return withEtag('"v3"', 200, { id: 'event-1' });
		});
		await mountSave(ctx).handleSave(false);
		expect(ctx.logoFile).toBe(second);
	});

	it('keeps a resource picked during the save as unsaved', async () => {
		const ctx = makeCtx();
		(ctx as { selectedResourceIds: string[] }).selectedResourceIds = ['r1'];
		associations.saveResourceAssociations.mockImplementation(async () => {
			// The organizer links another resource while the association save runs.
			(ctx as { selectedResourceIds: string[] }).selectedResourceIds = ['r1', 'r2'];
		});
		await mountSave(ctx).handleSave(false);
		expect(associations.saveResourceAssociations).toHaveBeenCalledWith(
			expect.objectContaining({ selectedResourceIds: ['r1'] })
		);
		expect(ctx.initialResourceIds).toEqual(['r1']);
	});

	it('ignores a second save while one is running', async () => {
		let release: ((v: unknown) => void) | undefined;
		sdk.eventadmincoreUpdateEvent.mockReturnValue(
			new Promise((resolve) => {
				release = resolve;
			})
		);
		const ctx = makeCtx();
		const api = mountSave(ctx);
		const first = api.handleSave(false);
		await vi.waitFor(() => expect(sdk.eventadmincoreUpdateEvent).toHaveBeenCalledTimes(1));
		await api.handleSave(false);
		expect(sdk.eventadmincoreUpdateEvent).toHaveBeenCalledTimes(1);
		release?.(withEtag('"v2"'));
		await first;
	});
});

describe('event save: baseline and slug guard (#1400)', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		associations.saveResourceAssociations.mockResolvedValue(undefined);
		associations.saveTagAssociations.mockImplementation(
			async ({ currentTags }: { currentTags: string[] }) => currentTags
		);
		sdk.eventadmincoreUpdateEvent.mockResolvedValue(withEtag('"v2"'));
		sdk.eventadmincoreUpdateEventSchedule.mockResolvedValue(withEtag('"v3"', 200, {}));
	});

	it('captures the baseline from what was sent, with the tags that were saved', async () => {
		const ctx = makeCtx();
		(ctx as { formData: EditorFormData }).formData = { ...ctx.formData, tags: ['jazz'] };
		sdk.eventadmincoreUpdateEvent.mockImplementation(async () => {
			// An edit made while the PUT is in flight must not reach the baseline, but a tag
			// added then is saved by the tag step (it reads the tags after the PUT).
			(ctx as { formData: EditorFormData }).formData = {
				...ctx.formData,
				name: 'Edited later',
				tags: ['jazz', 'folk']
			};
			return withEtag('"v2"');
		});
		sdk.eventadmincoreUpdateEventSchedule.mockImplementation(async () => {
			// A tag added after the tag step is not saved: it must not reach the baseline.
			(ctx as { formData: EditorFormData }).formData = {
				...ctx.formData,
				tags: ['jazz', 'folk', 'late']
			};
			return withEtag('"v3"');
		});
		await mountSave(ctx).handleSave(false);

		const sentTags = associations.saveTagAssociations.mock.calls[0][0].currentTags;
		expect(sentTags).toEqual(['jazz', 'folk']);
		const sent = vi.mocked(ctx.captureBaseline).mock.calls[0][0];
		expect(sent?.name).toBe('Summer party');
		expect(sent?.tags).toEqual(sentTags);
	});

	it('does not start a save while a slug change is pending', async () => {
		const ctx = makeCtx();
		(ctx as { slugSaving: boolean }).slugSaving = true;
		await mountSave(ctx).handleSave(false);
		expect(sdk.eventadmincoreUpdateEvent).not.toHaveBeenCalled();
	});
});

describe('event save: FAQ', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		associations.saveResourceAssociations.mockResolvedValue(undefined);
		associations.saveTagAssociations.mockResolvedValue([]);
	});

	it('sends the entries with the ETag of the schedule response, after the schedule', async () => {
		const order: string[] = [];
		sdk.eventadmincoreUpdateEvent.mockResolvedValue(withEtag('"v2"'));
		sdk.eventadmincoreUpdateEventSchedule.mockImplementation(async () => {
			order.push('schedule');
			return withEtag('"v3"', 200, {});
		});
		sdk.eventadmincoreUpdateEventFaq.mockImplementation(async () => {
			order.push('faq');
			return withEtag('"v4"', 200, {});
		});
		const ctx = makeCtx();
		ctx.faq.attempted = true;
		await mountSave(ctx).handleSave(false);

		expect(order).toEqual(['schedule', 'faq']);
		const call = sdk.eventadmincoreUpdateEventFaq.mock.calls[0][0];
		expect(call.path).toEqual({ event_id: 'event-1' });
		expect(call.body).toEqual({ entries: [{ question: 'Parking?', answer: 'Yes' }] });
		expect(call.headers).toEqual({ 'If-Match': '"v3"' });
		expect(ctx.etag).toBe('"v4"');
		expect(ctx.faq.attempted).toBe(false);
	});

	it('an invalid FAQ blocks the save before any request', async () => {
		const ctx = makeCtx();
		ctx.faq.rows = [{ id: 1, question: 'Only a question', answer: '' }];
		await mountSave(ctx).handleSave(false);

		expect(ctx.faq.attempted).toBe(true);
		expect(ctx.errorMessage).toBe(
			'Complete or remove the unfinished FAQ entries, then save again.'
		);
		expect(sdk.eventadmincoreUpdateEvent).not.toHaveBeenCalled();
		expect(sdk.eventadmincoreUpdateEventSchedule).not.toHaveBeenCalled();
		expect(sdk.eventadmincoreUpdateEventFaq).not.toHaveBeenCalled();
	});

	it('shows the reason when the FAQ is refused', async () => {
		sdk.eventadmincoreUpdateEvent.mockResolvedValue(withEtag('"v2"'));
		sdk.eventadmincoreUpdateEventSchedule.mockResolvedValue(withEtag('"v3"', 200, {}));
		sdk.eventadmincoreUpdateEventFaq.mockResolvedValue({
			data: undefined,
			error: { errors: { entries: ['Too many entries.'] } },
			response: new Response(null, { status: 400 })
		});
		const ctx = makeCtx();
		await mountSave(ctx).handleSave(false);
		expect(ctx.errorMessage).toBe('Too many entries.');
	});
});

describe('event save: organization visibility prompt (#1470)', () => {
	const tooLow = () => ({
		data: undefined,
		error: { code: 'org_visibility_too_low', required_min: 'unlisted', detail: 'Org too hidden' },
		response: new Response(null, { status: 409 })
	});

	beforeEach(() => {
		vi.clearAllMocks();
		associations.saveResourceAssociations.mockResolvedValue(undefined);
		associations.saveTagAssociations.mockResolvedValue([]);
		sdk.eventadmincoreUpdateEventSchedule.mockResolvedValue({ data: {}, error: undefined });
	});

	it('retries the update with the chosen visibility and carries on saving', async () => {
		sdk.eventadmincoreUpdateEvent
			.mockResolvedValueOnce(tooLow())
			.mockResolvedValueOnce({ data: { id: 'event-1' }, error: undefined });
		const ctx = makeCtx();
		const ask = vi.fn().mockResolvedValue('public');
		(ctx as { orgVisibilityPrompt: unknown }).orgVisibilityPrompt = {
			ask,
			inform: vi.fn().mockResolvedValue(undefined)
		};
		await mountSave(ctx).handleSave(false);

		expect(ask).toHaveBeenCalledWith({ requiredMin: 'unlisted', allowed: undefined });
		expect(sdk.eventadmincoreUpdateEvent).toHaveBeenCalledTimes(2);
		expect(sdk.eventadmincoreUpdateEvent.mock.calls[0][0].body).not.toHaveProperty(
			'org_visibility'
		);
		expect(sdk.eventadmincoreUpdateEvent.mock.calls[1][0].body).toMatchObject({
			org_visibility: 'public'
		});
		expect(ctx.errorMessage).toBeNull();
		expect(sdk.eventadmincoreUpdateEventSchedule).toHaveBeenCalled();
		expect(ctx.captureBaseline).toHaveBeenCalled();
	});

	it('reloads the organization once the save has finished, not during it', async () => {
		let sawInvalidateDuringSave = true;
		sdk.eventadmincoreUpdateEvent
			.mockResolvedValueOnce(tooLow())
			.mockResolvedValueOnce({ data: { id: 'event-1' }, error: undefined });
		sdk.eventadmincoreUpdateEventSchedule.mockImplementation(async () => {
			sawInvalidateDuringSave = vi.mocked(invalidate).mock.calls.length > 0;
			return { data: {}, error: undefined };
		});
		const ctx = makeCtx();
		(ctx as { orgVisibilityPrompt: unknown }).orgVisibilityPrompt = {
			ask: vi.fn().mockResolvedValue('public'),
			inform: vi.fn().mockResolvedValue(undefined)
		};
		await mountSave(ctx).handleSave(false);

		expect(sawInvalidateDuringSave).toBe(false);
		expect(invalidate).toHaveBeenCalledOnce();
		expect(invalidate).toHaveBeenCalledWith('app:org-admin');
	});

	it('still reloads the organization when a later step fails', async () => {
		sdk.eventadmincoreUpdateEvent
			.mockResolvedValueOnce(tooLow())
			.mockResolvedValueOnce({ data: { id: 'event-1' }, error: undefined });
		sdk.eventadmincoreUpdateEventSchedule.mockResolvedValue({
			data: undefined,
			error: { detail: 'nope' }
		});
		const ctx = makeCtx();
		(ctx as { orgVisibilityPrompt: unknown }).orgVisibilityPrompt = {
			ask: vi.fn().mockResolvedValue('public'),
			inform: vi.fn().mockResolvedValue(undefined)
		};
		await mountSave(ctx).handleSave(false);

		expect(ctx.errorMessage).not.toBeNull();
		expect(invalidate).toHaveBeenCalledOnce();
	});

	it('save and exit after an org change navigates with invalidateAll and never invalidates', async () => {
		sdk.eventadmincoreUpdateEvent
			.mockResolvedValueOnce(tooLow())
			.mockResolvedValueOnce({ data: { id: 'event-1' }, error: undefined });
		const ctx = makeCtx();
		(ctx as { orgVisibilityPrompt: unknown }).orgVisibilityPrompt = {
			ask: vi.fn().mockResolvedValue('public'),
			inform: vi.fn().mockResolvedValue(undefined)
		};
		await mountSave(ctx).handleSave(true);

		expect(goto).toHaveBeenCalledOnce();
		expect(vi.mocked(goto).mock.calls[0][1]).toMatchObject({ invalidateAll: true });
		// A separate invalidate would replace the navigation token and abort the goto.
		expect(invalidate).not.toHaveBeenCalled();
	});

	it('save and exit without an org change navigates without invalidateAll', async () => {
		sdk.eventadmincoreUpdateEvent.mockResolvedValue({ data: { id: 'event-1' }, error: undefined });
		await mountSave(makeCtx()).handleSave(true);

		expect(goto).toHaveBeenCalledOnce();
		expect(vi.mocked(goto).mock.calls[0][1]).toMatchObject({ invalidateAll: false });
		expect(invalidate).not.toHaveBeenCalled();
	});

	it('does not reload the organization when no choice was applied', async () => {
		sdk.eventadmincoreUpdateEvent.mockResolvedValue({ data: { id: 'event-1' }, error: undefined });
		await mountSave(makeCtx()).handleSave(false);
		expect(invalidate).not.toHaveBeenCalled();
	});

	it('stops quietly when the organizer cancels the prompt', async () => {
		// (also: a cancel never reloads the organization)
		sdk.eventadmincoreUpdateEvent.mockResolvedValue(tooLow());
		const ctx = makeCtx();
		await mountSave(ctx).handleSave(false);

		expect(sdk.eventadmincoreUpdateEvent).toHaveBeenCalledTimes(1);
		expect(ctx.errorMessage).toBeNull();
		expect(ctx.isSaving).toBe(false);
		expect(ctx.captureBaseline).not.toHaveBeenCalled();
		expect(associations.saveResourceAssociations).not.toHaveBeenCalled();
		expect(associations.saveTagAssociations).not.toHaveBeenCalled();
		expect(sdk.eventadmincoreUpdateEventSchedule).not.toHaveBeenCalled();
		expect(sdk.eventadmincoreUpdateEventFaq).not.toHaveBeenCalled();
		expect(toast.success).not.toHaveBeenCalled();
		expect(invalidate).not.toHaveBeenCalled();
	});
});

describe('event save: refused fields are shown at their inputs (be#1996)', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		associations.saveResourceAssociations.mockResolvedValue(undefined);
		associations.saveTagAssociations.mockResolvedValue([]);
		sdk.eventadmincoreUpdateEventSchedule.mockResolvedValue({ data: {}, error: undefined });
	});

	const whenSection = (errors: Record<string, string>) =>
		buildEditorSections(errors).find((section) => section.id === 'section-when');

	for (const field of ['check_in_ends_at', 'check_in_lead_minutes', 'end']) {
		it(`${field}: sets the field error, keeps the banner and shows the Details tab`, async () => {
			sdk.eventadmincoreUpdateEvent.mockResolvedValue(refused({ [field]: ['Refused text.'] }));
			const ctx = { ...makeCtx(), showTabs: true };
			await mountSave(ctx).handleSave(false);

			expect(ctx.validationErrors).toEqual({ [field]: 'Refused text.' });
			expect(ctx.errorMessage).toBe('Refused text.');
			expect(ctx.handleTabChange).toHaveBeenCalledWith('details');
			expect(whenSection(ctx.validationErrors)?.hasError).toBe(true);
		});
	}

	it('keeps a field with no input in the section to the banner only', async () => {
		sdk.eventadmincoreUpdateEvent.mockResolvedValue(refused({ event_type: ['Too strict.'] }));
		const ctx = { ...makeCtx(), showTabs: true };
		await mountSave(ctx).handleSave(false);

		expect(ctx.validationErrors).toEqual({});
		expect(ctx.errorMessage).toBe('Too strict.');
		expect(ctx.handleTabChange).not.toHaveBeenCalled();
	});
});

describe('event save: checkboxes (#1610)', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		associations.saveResourceAssociations.mockResolvedValue(undefined);
		associations.saveTagAssociations.mockResolvedValue([]);
		sdk.eventadmincoreUpdateEvent.mockResolvedValue({ data: {}, error: undefined });
		sdk.eventadmincoreUpdateEventSchedule.mockResolvedValue({ data: {}, error: undefined });
	});

	it('blocks the save on an invalid row and marks the Attendance section', async () => {
		const ctx = makeCtx();
		ctx.formData.checkbox_rows = [newCheckboxRow(' ')];
		await mountSave(ctx).handleSave(false);

		expect(sdk.eventadmincoreUpdateEvent).not.toHaveBeenCalled();
		const marked = buildEditorSections(ctx.validationErrors).filter((s) => s.hasError);
		expect(marked.map((s) => s.id)).toEqual(['section-attendance']);
	});

	it('sends the list and takes the sent rows as the saved state', async () => {
		const ctx = makeCtx();
		ctx.formData.checkbox_rows = [newCheckboxRow('Rules')];
		await mountSave(ctx).handleSave(false);

		expect(sdk.eventadmincoreUpdateEvent.mock.calls[0][0].body.checkboxes).toEqual([
			{ text: 'Rules', required: true }
		]);
		expect(vi.mocked(ctx.captureBaseline).mock.calls[0][0]?.checkbox_rows).toEqual(
			ctx.formData.checkbox_rows
		);
	});
});

describe('event save: tag chips show the stored casing (#1325)', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		associations.saveResourceAssociations.mockResolvedValue(undefined);
		associations.saveTagAssociations.mockResolvedValue(['Fun']);
		sdk.eventadmincoreUpdateEvent.mockResolvedValue(withEtag('"v2"'));
		sdk.eventadmincoreUpdateEventSchedule.mockResolvedValue(withEtag('"v3"', 200, {}));
	});

	const typed = (tags: string[]) => {
		const ctx = makeCtx();
		ctx.formData.tags = tags;
		return ctx;
	};

	it('corrects the chips, and the baseline equals the form', async () => {
		const ctx = typed(['fun']);
		await mountSave(ctx).handleSave(false);

		expect(ctx.formData.tags).toEqual(['Fun']);
		expect(ctx.initialTags).toEqual(['Fun']);
		expect(vi.mocked(ctx.captureBaseline).mock.calls[0][0]?.tags).toEqual(ctx.formData.tags);
	});

	it('keeps a tag typed during the tag request, outside the baseline', async () => {
		const ctx = typed(['fun']);
		associations.saveTagAssociations.mockImplementation(async () => {
			(ctx as { formData: EditorFormData }).formData = { ...ctx.formData, tags: ['fun', 'late'] };
			return ['Fun'];
		});
		await mountSave(ctx).handleSave(false);

		expect(ctx.formData.tags).toEqual(['Fun', 'late']);
		expect(ctx.initialTags).toEqual(['Fun']);
		expect(vi.mocked(ctx.captureBaseline).mock.calls[0][0]?.tags).toEqual(['Fun']);
	});

	it('corrects the chips when the removal is refused after the add', async () => {
		const { SaveStepError } = await import('./save-errors');
		associations.saveTagAssociations.mockRejectedValue(
			new SaveStepError('No.', { savedTags: ['old', 'Fun'] })
		);
		const ctx = typed(['fun']);
		await mountSave(ctx).handleSave(false);

		expect(ctx.formData.tags).toEqual(['Fun']);
		expect(ctx.initialTags).toEqual(['old', 'Fun']);
		expect(ctx.errorMessage).toBe('No.');
	});

	it('leaves a form without a tag list alone', async () => {
		const ctx = makeCtx();
		delete ctx.formData.tags;
		await mountSave(ctx).handleSave(false);

		expect(ctx.formData.tags).toBeUndefined();
		expect(ctx.errorMessage).toBeNull();
		expect(ctx.captureBaseline).toHaveBeenCalledOnce();
	});
});
