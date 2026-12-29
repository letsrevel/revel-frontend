<script lang="ts">
	import type { AccessState } from '$lib/utils/sale-stop';
	import type {
		CitySchema,
		EventSeriesRetrieveSchema,
		OrganizationRetrieveSchema,
		VenueDetailSchema
	} from '$lib/api/generated/types.gen';
	import type { OrganizationQuestionnaireInListSchema } from '$lib/api/generated';
	import type { ScheduleRow } from '../schedule-rows';
	import type { FaqDraft } from '$lib/components/faq/faq-draft.svelte';
	import BasicsSection from './sections/BasicsSection.svelte';
	import WhenSection from './sections/WhenSection.svelte';
	import WhereSection from './sections/WhereSection.svelte';
	import AccessSection from './sections/AccessSection.svelte';
	import AttendanceSection from './sections/AttendanceSection.svelte';
	import EventPageSection from './sections/EventPageSection.svelte';
	import FaqEditorSection from './sections/FaqEditorSection.svelte';
	import ExtrasSection from './sections/ExtrasSection.svelte';
	import type { EditorFormData, EditorMode, EditorUpdate, ImageUpdate } from './types';

	interface Props {
		formData: EditorFormData;
		validationErrors: Record<string, string>;
		/**
		 * `create` renders only Basics (name), Date & time (start/end) and Access
		 * (visibility, type, ticketing choice) — the same section components, gated.
		 */
		mode: EditorMode;
		isEditMode: boolean;
		/** Ticketing mode can no longer change (the event exists). */
		ticketingLocked: boolean;
		onUpdate: EditorUpdate;
		onUpdateImages: ImageUpdate;
		eventId: string | null;
		eventSlug?: string;
		organization: OrganizationRetrieveSchema;
		accessToken?: string;
		eventSeries: EventSeriesRetrieveSchema[];
		questionnaires: OrganizationQuestionnaireInListSchema[];
		seriesQuestionnaires?: OrganizationQuestionnaireInListSchema[];
		/** False while the questionnaires load (see AccessSection). */
		questionnairesReady?: boolean;
		selectedCity: CitySchema | null;
		selectedVenue: VenueDetailSchema | null;
		onCitySelect: (city: CitySchema | null) => void;
		onVenueSelect: (venue: VenueDetailSchema | null) => void;
		/** Map embed as last saved (see LocationSection). */
		savedMapsEmbed?: string | null;
		effectiveVatCountry?: string;
		vatCountryMismatch?: boolean;
		selectedResourceIds: string[];
		onResourcesChange: (ids: string[]) => void;
		/** A resource was created from the editor; the backend already linked it to the event. */
		onResourceCreated?: (resourceId: string) => void;
		scheduleRows: ScheduleRow[];
		/** FAQ rows; saved by the editor's main Save. */
		faq: FaqDraft;
		disabled: boolean;
		/** Saved event status; unset while creating. */
		status?: string;
		/** The event as last saved, for the outside-sale warning; unset while creating or loading. */
		savedAccess?: AccessState;
		/** The inline slug edit gave the event a new ETag (#1400). */
		onEtag?: (etag: string) => void;
		/** The editor's held ETag: the inline slug change checks it first (see EssentialsStepSlugEditor). */
		heldEtag?: string | null;
		/** The inline slug change found the event changed elsewhere and did nothing. */
		onSlugConflict?: () => void;
		onSlugPendingChange?: (pending: boolean) => void;
	}

	let {
		formData,
		validationErrors,
		mode,
		isEditMode,
		ticketingLocked,
		onUpdate,
		onUpdateImages,
		eventId,
		eventSlug,
		organization,
		accessToken,
		eventSeries,
		questionnaires,
		seriesQuestionnaires,
		questionnairesReady,
		selectedCity,
		selectedVenue,
		onCitySelect,
		onVenueSelect,
		savedMapsEmbed,
		effectiveVatCountry = '',
		vatCountryMismatch = false,
		selectedResourceIds,
		onResourcesChange,
		onResourceCreated,
		scheduleRows = $bindable(),
		faq,
		disabled,
		status,
		savedAccess,
		onEtag,
		heldEtag = null,
		onSlugConflict,
		onSlugPendingChange
	}: Props = $props();

	const organizationId = $derived(organization.id);
	const organizationSlug = $derived(organization.slug);
</script>

<!-- Always-expanded sections, in the order of the organizer's questions:
     what is it, when, where, who can come, how many, what the page shows, extras. -->
<div class="space-y-8">
	<BasicsSection
		{formData}
		{validationErrors}
		{mode}
		{onUpdate}
		{onUpdateImages}
		eventId={eventId ?? undefined}
		{eventSlug}
		{organizationSlug}
		{onEtag}
		{heldEtag}
		{onSlugConflict}
		{onSlugPendingChange}
		{disabled}
	/>

	<WhenSection
		{formData}
		{validationErrors}
		{mode}
		{onUpdate}
		{eventId}
		bind:scheduleRows
		{disabled}
	/>

	{#if mode === 'edit'}
		<WhereSection
			{formData}
			{validationErrors}
			{organizationSlug}
			{selectedCity}
			{selectedVenue}
			{onCitySelect}
			{onVenueSelect}
			{onUpdate}
			{savedMapsEmbed}
			{effectiveVatCountry}
			{vatCountryMismatch}
		/>
	{/if}

	<AccessSection
		{formData}
		{mode}
		{ticketingLocked}
		{onUpdate}
		{questionnaires}
		{seriesQuestionnaires}
		{questionnairesReady}
		{eventId}
		{organizationId}
		{organizationSlug}
		{accessToken}
		{status}
		{savedAccess}
		acceptMembershipRequests={organization.accept_membership_requests}
	/>

	{#if mode === 'edit'}
		<AttendanceSection
			{savedAccess}
			{formData}
			{selectedVenue}
			{isEditMode}
			{onUpdate}
			{eventId}
			{validationErrors}
		/>
		<EventPageSection {formData} {onUpdate} />
		<FaqEditorSection {faq} {disabled} />
		<ExtrasSection
			{formData}
			{eventSeries}
			{onUpdate}
			{eventId}
			{organizationSlug}
			{organizationId}
			{selectedResourceIds}
			{onResourcesChange}
			{onResourceCreated}
		/>
	{/if}
</div>
