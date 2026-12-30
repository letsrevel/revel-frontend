import * as m from '$lib/paraglide/messages.js';
import { createMutation, type QueryClient } from '@tanstack/svelte-query';
import { tick } from 'svelte';
import { toast } from 'svelte-sonner';
import { goto } from '$app/navigation';
import { resolve } from '$app/paths';
import {
	organizationadmincoreCreateEvent,
	eventadmincoreUpdateEvent,
	eventadmincoreUpdateEventSchedule,
	eventadmincoreUpdateEventFaq
} from '$lib/api/generated/sdk.gen';
import type {
	EventCreateSchema,
	EventEditSchema,
	EventDetailSchema,
	EventScheduleSession,
	OrganizationRetrieveSchema
} from '$lib/api/generated/types.gen';
import type { FaqDraft } from '$lib/components/faq/faq-draft.svelte';
import {
	OrgVisibilityCancelled,
	invalidateOrgAdmin,
	throwIfOrgVisibilityRequired,
	withOrgVisibility,
	type OrgVisibilityPrompt
} from '$lib/components/organization/org-visibility-prompt.svelte';
import { orgVisibilityBody } from '$lib/utils/org-visibility-error';
import { toISOString } from '$lib/utils/datetime';
import { keepStoredCasing } from '$lib/utils/tags';
import { scrollToFirstInvalid } from '$lib/utils/scroll';
import { validateDetailsFields } from '../details-validation';
import { saveResourceAssociations, saveTagAssociations } from '../event-associations';
import { createEventImageMutations } from '../event-image-mutations.svelte';
import { buildEventCreateData, buildEditorUpdateData } from '../event-payload';
import type { EditorFormData } from './types';
import { SaveStepError, fieldErrorTexts, refusalMessage } from './save-errors';
import { StaleEventError, ifMatchHeaders, isPreconditionFailed, readEtag } from './etag';

export type ImageStep = 'deleteLogo' | 'deleteCoverArt' | 'logo' | 'coverArt';

/**
 * Component state the save flow reads and writes. The `$state` itself stays in
 * EventEditor.svelte; each member is a getter (and a setter where the flow writes).
 */
export interface EventSaveContext {
	readonly formData: EditorFormData;
	eventId: string | null;
	isSaving: boolean;
	/** An inline slug change is running: a save must not start until it ends. */
	readonly slugSaving: boolean;
	errorMessage: string | null;
	validationErrors: Record<string, string>;
	scheduleAttempted: boolean;
	readonly scheduleValid: boolean;
	readonly scheduleSessions: EventScheduleSession[];
	/** FAQ rows, saved through their own endpoint after the schedule. */
	readonly faq: FaqDraft;
	readonly selectedResourceIds: string[];
	initialResourceIds: string[];
	initialTags: string[];
	readonly logoFile: File | null;
	readonly coverArtFile: File | null;
	readonly deleteLogo: boolean;
	readonly deleteCoverArt: boolean;
	/**
	 * The event's ETag, sent as `If-Match` on updates. Seeded once from the page load,
	 * then replaced only by the responses of this editor's own writes. Null when unknown.
	 */
	etag: string | null;
	/** True after the backend refused a save because the event changed elsewhere (412). */
	conflict: boolean;
	readonly showTabs: boolean;
	readonly isEditMode: boolean;
	readonly existingEvent: EventDetailSchema | undefined;
	readonly organization: OrganizationRetrieveSchema;
	readonly queryClient: QueryClient;
	/** Asks the organizer to pick a more visible organization when the update needs it (#1470). */
	readonly orgVisibilityPrompt: Pick<OrgVisibilityPrompt, 'ask' | 'inform'>;
	/**
	 * One image step succeeded: forget its pending file or delete flag so a retry never repeats it.
	 * `sent` is the file that was uploaded. Clear the slot only while it still holds that file:
	 * the organizer may pick another one during the upload.
	 */
	onImageStepSaved: (step: ImageStep, sent?: File) => void;
	/**
	 * Fold a saved state into the unsaved-changes baseline. `sent` is the form data the save
	 * sent (omit it to use the live form): an edit made while the save ran stays unsaved.
	 */
	captureBaseline: (sent?: EditorFormData) => void;
	/** The event itself is stored; a later step can still be refused. */
	onEventStored: (sent: EditorFormData) => void;
	handleTabChange: (value: string) => void;
}

export { SaveStepError, refusalMessage };

/** Refused fields that the Date & time section shows next to their input. */
const WHEN_SECTION_FIELDS = [
	'start',
	'end',
	'check_in_starts_at',
	'check_in_lead_minutes',
	'check_in_ends_at'
];

export interface EventSave {
	handleSave: (andExit: boolean) => Promise<void>;
	handleCreateEvent: () => Promise<void>;
	createEventMutation: ReturnType<typeof createCreateEventMutation>;
	updateEventMutation: ReturnType<typeof createUpdateEventMutation>;
}

function createCreateEventMutation(ctx: EventSaveContext) {
	return createMutation(() => ({
		mutationFn: async (data: EventCreateSchema) => {
			const response = await organizationadmincoreCreateEvent({
				path: { slug: ctx.organization.slug },
				body: data
			});
			if (!response.data)
				throw new SaveStepError(
					refusalMessage(response.error, m['eventWizard.error_failedToCreate']())
				);
			return response.data;
		},
		onError: (error: Error) => {
			ctx.errorMessage = error.message || m['eventWizard.error_failedToCreate']();
		}
	}));
}

function createUpdateEventMutation(ctx: EventSaveContext, onOrgChanged: () => void) {
	return createMutation(() => ({
		mutationFn: async ({ id, data }: { id: string; data: Partial<EventEditSchema> }) => {
			return withOrgVisibility(
				async (orgVisibility) => {
					const response = await eventadmincoreUpdateEvent({
						path: { event_id: id },
						body: { ...(data as EventEditSchema), ...orgVisibilityBody(orgVisibility) },
						headers: ifMatchHeaders(ctx.etag)
					});
					if (isPreconditionFailed(response)) throw new StaleEventError();
					if (!response.data) {
						throwIfOrgVisibilityRequired(response.error);
						throw new SaveStepError(
							refusalMessage(response.error, m['eventWizard.error_failedToUpdate']()),
							{ fieldErrors: fieldErrorTexts(response.error) }
						);
					}
					ctx.etag = readEtag(response);
					return response.data;
				},
				ctx.orgVisibilityPrompt,
				{ onOrgChanged }
			);
		},
		onError: (error: Error) => {
			// A stale event is not an error message: handleSave shows the conflict banner.
			// A dismissed visibility prompt is not an error either: the save just stops.
			if (error instanceof StaleEventError || error instanceof OrgVisibilityCancelled) return;
			ctx.errorMessage = error.message || m['eventWizard.error_failedToUpdate']();
		}
	}));
}

/** Create/update flow of the event editor. Call it during component init (it creates mutations). */
export function createEventSave(ctx: EventSaveContext): EventSave {
	// --- Mutations ---

	const createEventMutation = createCreateEventMutation(ctx);
	// A retry that widened the organization makes the admin layout data stale. Reloading it
	// mid-save would rerun the edit page load (it awaits the layout), so record it and reload
	// once handleSave ends, in its `finally`, so a later failed step still triggers it.
	let orgChanged = false;
	const updateEventMutation = createUpdateEventMutation(ctx, () => {
		orgChanged = true;
	});

	// Image mutations (upload/delete logo & cover art) — shared factory
	const { uploadLogoMutation, uploadCoverArtMutation, deleteLogoMutation, deleteCoverArtMutation } =
		createEventImageMutations();

	// --- Schedule ---

	async function saveSchedule(currentEventId: string): Promise<void> {
		const response = await eventadmincoreUpdateEventSchedule({
			path: { event_id: currentEventId },
			body: { sessions: ctx.scheduleSessions },
			headers: ifMatchHeaders(ctx.etag)
		});
		if (isPreconditionFailed(response)) throw new StaleEventError();
		if (response.error) {
			throw new SaveStepError(refusalMessage(response.error, m['eventScheduleAdmin.saveError']()));
		}
		ctx.etag = readEtag(response);
	}

	// --- FAQ ---

	async function saveFaq(currentEventId: string): Promise<void> {
		const response = await eventadmincoreUpdateEventFaq({
			path: { event_id: currentEventId },
			body: { entries: ctx.faq.entries },
			headers: ifMatchHeaders(ctx.etag)
		});
		if (isPreconditionFailed(response)) throw new StaleEventError();
		if (response.error) {
			throw new SaveStepError(refusalMessage(response.error, m['faq.admin.saveError']()));
		}
		ctx.etag = readEtag(response);
	}

	// --- Tags ---

	/** Show the stored casing on the chips. A tag typed during the save stays as typed. */
	function adoptStoredTagCasing(): void {
		const { tags } = ctx.formData;
		if (tags) ctx.formData.tags = keepStoredCasing(tags, ctx.initialTags);
	}

	// --- Validation ---

	/* eslint-disable svelte/prefer-svelte-reactivity -- not reactive state: throwaway Dates compared synchronously */
	function validateEssentials(): boolean {
		const formData = ctx.formData;
		const errors: Record<string, string> = {};
		if (!formData.name || formData.name.trim().length < 3) {
			errors.name = m['eventWizard.error_nameRequired']();
		}
		if (!formData.start) {
			errors.start = m['eventWizard.error_startRequired']();
		} else if (!ctx.isEditMode) {
			// Future-start is only enforced at creation: editing may legitimately
			// happen after the event began (the backend allows it).
			const startDate = new Date(formData.start);
			if (startDate <= new Date()) {
				errors.start = m['eventWizard.error_startFuture']();
			}
		}
		if (!formData.is_open_ended) {
			if (!formData.end) {
				errors.end = m['essentialsStep.error_endRequired']();
			} else if (formData.start && new Date(formData.end) <= new Date(formData.start)) {
				errors.end = m['essentialsStep.error_endAfterStart']();
			}
		}
		ctx.validationErrors = errors;
		return Object.keys(errors).length === 0;
	}

	/* eslint-enable svelte/prefer-svelte-reactivity */

	function validateDetails(): boolean {
		const errors = validateDetailsFields(ctx.formData, ctx.existingEvent?.location_maps_embed);
		ctx.validationErrors = errors;
		return Object.keys(errors).length === 0;
	}

	function gotoEditPage(id: string): Promise<void> {
		return goto(
			resolve('/(auth)/org/[slug]/admin/events/[event_id]/edit', {
				slug: ctx.organization.slug,
				event_id: id
			})
		);
	}

	// --- Creation flow: Step 1 submit ---

	async function handleCreateEvent(): Promise<void> {
		if (ctx.eventId) return gotoEditPage(ctx.eventId); // already created: never POST twice
		if (!validateEssentials()) {
			ctx.errorMessage = m['eventWizard.error_fixValidation']();
			toast.error(m['eventEditor.validationErrorToast']());
			scrollToFirstInvalid();
			return;
		}

		ctx.errorMessage = null;
		ctx.isSaving = true;

		try {
			const startIso = toISOString(ctx.formData.start);
			if (!ctx.formData.name || !startIso) {
				ctx.errorMessage = m['eventWizard.error_fixValidation']();
				return;
			}
			const createData = buildEventCreateData(ctx.formData, ctx.formData.name, startIso);

			const result = await createEventMutation.mutateAsync(createData);
			ctx.eventId = result.id;
			ctx.captureBaseline();
			toast.success(m['eventWizard.eventCreatedSuccess']());
			// Hand over to the full editor on its own page (top of page, tabs, status).
			invalidateEventQueries(result.id);
			await gotoEditPage(result.id);
		} catch (error) {
			console.error('Create event error:', error);
		} finally {
			ctx.isSaving = false;
		}
	}

	function invalidateEventQueries(id: string): void {
		const queryClient = ctx.queryClient;
		queryClient.invalidateQueries({ queryKey: ['events'] });
		queryClient.invalidateQueries({ queryKey: ['event', id] });
		// Keep the dashboard truthful after create/update (prefix match covers
		// the parameterised "Your Events" / calendar keys).
		queryClient.invalidateQueries({ queryKey: ['dashboard-your-events'] });
		queryClient.invalidateQueries({ queryKey: ['dashboard-has-events'] });
		queryClient.invalidateQueries({ queryKey: ['dashboard-calendar'] });
	}

	/** Show the refused fields next to their inputs, in addition to the banner. */
	async function showFieldErrors(fieldErrors: Record<string, string>): Promise<void> {
		const shown = Object.entries(fieldErrors).filter(([key]) => WHEN_SECTION_FIELDS.includes(key));
		if (shown.length === 0) return;
		ctx.validationErrors = Object.fromEntries(shown);
		if (ctx.showTabs) ctx.handleTabChange('details');
		await tick();
		scrollToFirstInvalid();
	}

	// --- Unified save function ---

	async function handleSave(andExit: boolean): Promise<void> {
		// A second click or the Save and exit shortcut while a save runs, or a slug change is pending.
		if (ctx.isSaving || ctx.slugSaving) return;
		if (!validateEssentials() || !validateDetails()) {
			ctx.errorMessage = m['eventWizard.error_fixValidation']();
			toast.error(m['eventEditor.validationErrorToast']());
			// Name / city live in Details; Save is also reachable from Ticketing.
			if (ctx.showTabs) ctx.handleTabChange('details');
			await tick();
			scrollToFirstInvalid();
			return;
		}

		if (!ctx.scheduleValid) {
			ctx.scheduleAttempted = true;
			// ScheduleEditor lives in the Details tab — surface it before scrolling.
			if (ctx.showTabs) ctx.handleTabChange('details');
			ctx.errorMessage = m['eventScheduleAdmin.incompleteError']();
			toast.error(m['eventScheduleAdmin.incompleteError']());
			await tick();
			scrollToFirstInvalid();
			return;
		}

		if (!ctx.faq.valid) {
			ctx.faq.attempted = true;
			// The FAQ editor lives in the Details tab too.
			if (ctx.showTabs) ctx.handleTabChange('details');
			ctx.errorMessage = m['faq.admin.incompleteError']();
			toast.error(m['faq.admin.incompleteError']());
			await tick();
			scrollToFirstInvalid();
			return;
		}

		const eventId = ctx.eventId;
		if (!eventId) {
			ctx.errorMessage = m['eventWizard.error_eventIdNotFound']();
			return;
		}

		ctx.errorMessage = null;
		ctx.isSaving = true;

		try {
			const formData = ctx.formData;
			const startIso = toISOString(formData.start);
			if (!formData.name || !startIso || !formData.city_id) {
				ctx.errorMessage = m['eventWizard.error_fixValidation']();
				return;
			}
			const updateData = buildEditorUpdateData(formData, startIso);
			// The saved baseline is what was sent: the form may change while the save runs.
			const sentFormData = $state.snapshot(formData) as EditorFormData;
			const sentResourceIds = [...ctx.selectedResourceIds];

			await updateEventMutation.mutateAsync({ id: eventId, data: updateData });
			ctx.onEventStored(sentFormData);

			// Images. Each step forgets its pending file as soon as it succeeds, so a retry
			// after a later refusal does not upload or delete the same image again.
			if (ctx.deleteLogo) {
				ctx.etag = (await deleteLogoMutation.mutateAsync(eventId)).etag;
				ctx.onImageStepSaved('deleteLogo');
			}
			if (ctx.deleteCoverArt) {
				ctx.etag = (await deleteCoverArtMutation.mutateAsync(eventId)).etag;
				ctx.onImageStepSaved('deleteCoverArt');
			}
			const logoFile = ctx.logoFile;
			if (logoFile) {
				ctx.etag = (await uploadLogoMutation.mutateAsync({ id: eventId, file: logoFile })).etag;
				ctx.onImageStepSaved('logo', logoFile);
			}
			const coverArtFile = ctx.coverArtFile;
			if (coverArtFile) {
				ctx.etag = (
					await uploadCoverArtMutation.mutateAsync({ id: eventId, file: coverArtFile })
				).etag;
				ctx.onImageStepSaved('coverArt', coverArtFile);
			}

			// Save associations
			await saveResourceAssociations({
				organizationSlug: ctx.organization.slug,
				selectedResourceIds: sentResourceIds,
				initialResourceIds: ctx.initialResourceIds,
				eventId
			});
			// The resources that were sent are the new saved state; a change made during the save stays unsaved.
			ctx.initialResourceIds = sentResourceIds;
			// Read after the PUT: a tag added while it was in flight must still be saved.
			const sentTags = [...(ctx.formData.tags || [])];
			try {
				ctx.initialTags = await saveTagAssociations({
					eventId,
					currentTags: sentTags,
					initialTags: ctx.initialTags
				});
			} catch (error) {
				// Tags added before a refused removal are stored: they are the saved state now.
				if (error instanceof SaveStepError && error.savedTags) {
					ctx.initialTags = error.savedTags;
					adoptStoredTagCasing();
				}
				throw error;
			}
			// The sent tags in their stored casing: the baseline then matches the chips.
			sentFormData.tags = ctx.initialTags;
			adoptStoredTagCasing();
			await saveSchedule(eventId);
			await saveFaq(eventId);

			invalidateEventQueries(eventId);

			ctx.conflict = false;
			ctx.captureBaseline(sentFormData);
			ctx.scheduleAttempted = false;
			ctx.faq.attempted = false;
			toast.success(m['eventWizard.eventUpdatedSuccess']());

			if (andExit) {
				// A separate invalidate would replace the navigation token and abort this goto,
				// so an org change rides on the navigation itself.
				const invalidateAll = orgChanged;
				orgChanged = false;
				void goto(resolve('/(auth)/org/[slug]/admin/events', { slug: ctx.organization.slug }), {
					invalidateAll
				});
			}
		} catch (error) {
			if (error instanceof StaleEventError) {
				// Someone else saved first. Keep the organizer's edits and show the conflict banner.
				ctx.conflict = true;
				ctx.errorMessage = null;
				return;
			}
			if (error instanceof OrgVisibilityCancelled) {
				// The organizer dismissed the visibility prompt. Stop quietly: no banner,
				// no later steps, and the form stays dirty (no baseline capture).
				ctx.errorMessage = null;
				return;
			}
			console.error('Save error:', error);
			// A refused step names its reason; anything else (network, an unexpected
			// throw) keeps the generic message. The schedule is saved last, so a refusal
			// earlier on must be visible or the organizer believes the schedule saved.
			ctx.errorMessage =
				error instanceof SaveStepError
					? error.message
					: m['eventWizard.error_failedToSaveDetails']();
			if (error instanceof SaveStepError) await showFieldErrors(error.fieldErrors ?? {});
		} finally {
			ctx.isSaving = false;
			if (orgChanged) {
				orgChanged = false;
				invalidateOrgAdmin();
			}
		}
	}

	return { handleSave, handleCreateEvent, createEventMutation, updateEventMutation };
}
