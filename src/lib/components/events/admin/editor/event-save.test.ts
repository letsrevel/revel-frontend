import { render } from '@testing-library/svelte';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { QueryClient } from '@tanstack/svelte-query';
import QueryClientTestWrapper from '$lib/test-utils/QueryClientTestWrapper.svelte';
import type { EventDetailSchema, OrganizationRetrieveSchema } from '$lib/api/generated/types.gen';
import EventSaveHarness from './EventSaveHarness.test.svelte';
import { refusalMessage, type EventSave, type EventSaveContext } from './event-save.svelte';
import type { EditorFormData } from './types';

const sdk = vi.hoisted(() => ({
	organizationadmincoreCreateEvent: vi.fn(),
	eventadmincoreUpdateEvent: vi.fn(),
	eventadmincoreUpdateEventSchedule: vi.fn()
}));
vi.mock('$lib/api/generated/sdk.gen', () => sdk);
const associations = vi.hoisted(() => ({
	saveResourceAssociations: vi.fn(),
	saveTagAssociations: vi.fn()
}));
vi.mock('../event-associations', () => associations);
vi.mock('$app/navigation', () => ({ goto: vi.fn() }));
vi.mock('svelte-sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

function makeCtx(): EventSaveContext {
	return {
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
		errorMessage: null,
		validationErrors: {},
		scheduleAttempted: false,
		scheduleValid: true,
		scheduleSessions: [],
		selectedResourceIds: [],
		initialResourceIds: [],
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
		captureBaseline: vi.fn(),
		handleTabChange: vi.fn()
	};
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
