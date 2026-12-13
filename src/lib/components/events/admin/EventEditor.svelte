<script lang="ts">
	import * as m from '$lib/paraglide/messages.js';
	import { useIsMutating, useQueryClient } from '@tanstack/svelte-query';
	import {
		eventpublicdetailsListResources,
		questionnaireListOrgQuestionnaires
	} from '$lib/api/generated/sdk.gen';
	import { toDateTimeLocal } from '$lib/utils/datetime';
	import OrgVisibilityPublishDialog from '$lib/components/organization/OrgVisibilityPublishDialog.svelte';
	import { createOrgVisibilityPrompt } from '$lib/components/organization/org-visibility-prompt.svelte';
	import { createEventSave } from './editor/event-save.svelte';
	import type {
		EventDetailSchema,
		CitySchema,
		VenueDetailSchema,
		OrganizationRetrieveSchema,
		OrganizationQuestionnaireInListSchema,
		EventSeriesRetrieveSchema
	} from '$lib/api/generated/types.gen';
	import { goto } from '$app/navigation';
	import { authStore } from '$lib/stores/auth.svelte';
	import DetailsSections from './editor/DetailsSections.svelte';
	import { FaqDraft } from '$lib/components/faq/faq-draft.svelte';
	import type { EditorFormData, EditorMode, EditorUpdate, ImageUpdate } from './editor/types';
	import {
		sessionsToRows,
		rowsToSessions,
		scheduleRowsValid,
		type ScheduleRow
	} from './schedule-rows';
	import type { StripeSetupState } from '$lib/utils/org-setup-progress';
	import TicketingStep from './TicketingStep.svelte';
	import { platformFeeInfoFrom } from '$lib/utils/fees';
	import { orgVatContextFrom } from './tier-vat';
	import SaveBar from './SaveBar.svelte';
	import StaleEventBar from './editor/StaleEventBar.svelte';
	import EventGlance from './editor/EventGlance.svelte';
	import EditorShell from './editor/EditorShell.svelte';
	import { applyVenue } from './editor/venue-selection';
	import EditorSectionNav from './editor/EditorSectionNav.svelte';
	import { buildEditorSections, buildNavTabs } from './editor/sections';
	import { buildDirtySnapshot, type DirtySnapshotInput } from './editor/dirty-snapshot';
	import { onMount, tick } from 'svelte';
	import ListingsStep from './listings/ListingsStep.svelte';
	import * as Tabs from '$lib/components/ui/tabs';
	import EditorTabList from './editor/EditorTabList.svelte';
	import NextStepCard from './editor/NextStepCard.svelte';
	import type { NavTab } from './editor/EditorSectionNav.svelte';
	import { mergeLoadedResources } from './editor/resource-merge';

	interface Props {
		organization: OrganizationRetrieveSchema;
		existingEvent?: EventDetailSchema;
		/** The event's ETag from the admin load (edit mode). Seeded once; see `etag` below. */
		etag?: string | null;
		userCity?: CitySchema | null;
		orgCity?: CitySchema | null;
		eventSeries?: EventSeriesRetrieveSchema[];
		onlinePaymentSetup?: StripeSetupState;
		initialTab?: 'details' | 'ticketing' | 'listings';
		/** Owner-only actions on the Listings tab (connecting a platform) link to Integrations. */
		isOwner?: boolean;
		canUseVereinPreset?: boolean;
		/** Create mode: `start` to seed the form with, from the ExdatesChipList action (`?start=<ISO>`). */
		initialStart?: string | null;
		/** Optional event-series id to pre-select (create mode only), same chip action. */
		initialEventSeriesId?: string | null;
		/** Edit mode: public preview link, shown next to Save in the rail and the bottom bar. */
		previewHref?: string;
		/** Edit mode, drafts only: publishes the event. The Publish button renders only when set. */
		onPublish?: () => void;
		publishing?: boolean;
	}

	const {
		organization,
		existingEvent,
		etag: initialEtag = null,
		userCity,
		orgCity,
		onlinePaymentSetup = 'ready',
		eventSeries = [],
		initialTab,
		isOwner = false,
		canUseVereinPreset = false,
		initialStart,
		initialEventSeriesId,
		previewHref,
		onPublish,
		publishing = false
	}: Props = $props();

	const queryClient = useQueryClient();
	const orgVisibilityPrompt = createOrgVisibilityPrompt();

	let eventId = $state<string | null>(existingEvent?.id || null);
	let isSaving = $state(false);
	let errorMessage = $state<string | null>(null);
	// Sent as `If-Match` on saves (#1400). Seeded ONCE, like the form: a refetched newer ETag
	// with the old form values would bring back the lost update. Only own writes change it.
	// svelte-ignore state_referenced_locally
	let etag = $state<string | null>(initialEtag);
	// The backend refused a save: the event changed elsewhere (412).
	let conflict = $state(false);
	// An inline slug change (and its ETag check) is running: Save waits for it.
	let slugSaving = $state(false);
	let selectedResourceIds = $state<string[]>([]);
	let initialResourceIds = $state<string[]>([]);
	let assignedQuestionnaires = $state<OrganizationQuestionnaireInListSchema[]>([]);
	let initialTags = $state<string[]>(existingEvent?.tags || []);

	// Form data (declared before the derived state that reads it)
	let formData = $state<EditorFormData>({
		id: existingEvent?.id,
		seats_held: existingEvent?.seats_held ?? 0,
		name: existingEvent?.name || '',
		start: toDateTimeLocal(existingEvent?.start) || '',
		end: toDateTimeLocal(existingEvent?.end) || '',
		is_open_ended: existingEvent?.is_open_ended ?? false,
		city_id: existingEvent?.city?.id || orgCity?.id || userCity?.id || null,
		visibility: existingEvent?.visibility || 'public',
		event_type: existingEvent?.event_type || 'public',
		requires_ticket: existingEvent?.requires_ticket || false,
		description: existingEvent?.description || '',
		address: existingEvent?.address || '',
		rsvp_before: toDateTimeLocal(existingEvent?.rsvp_before) || null,
		max_attendees: existingEvent?.max_attendees || undefined,
		// A saved null means "no limit" (#1410): keep it. Only a new event starts at 1.
		max_tickets_per_user: existingEvent ? (existingEvent.max_tickets_per_user ?? null) : 1,
		waitlist_open: existingEvent?.waitlist_open || false,
		invitation_message: existingEvent?.invitation_message || '',
		check_in_starts_at: toDateTimeLocal(existingEvent?.check_in_starts_at) || null,
		check_in_ends_at: toDateTimeLocal(existingEvent?.check_in_ends_at) || null,
		potluck_open: existingEvent?.potluck_open || false,
		accept_invitation_requests: existingEvent?.accept_invitation_requests || false,
		accept_rsvp_notes: existingEvent?.accept_rsvp_notes || false,
		// Seeded from the server so an edit round-trips the organizer's real
		// disclosure choices. Left `undefined` on create, which omits the field
		// (see visibilitySettingsForWrite in event-payload.ts) — an unseeded
		// all-`true` default would silently re-disclose a hidden count.
		visibility_settings: existingEvent?.visibility_settings,
		apply_before: toDateTimeLocal(existingEvent?.apply_before) || null,
		can_attend_without_login: existingEvent?.can_attend_without_login || false,
		// Backend default is `true`, so seed with `?? true` — not `|| false`.
		require_ticket_names: existingEvent?.require_ticket_names ?? true,
		requires_full_profile: existingEvent?.requires_full_profile || false,
		is_virtual: existingEvent?.is_virtual || false,
		vat_country_code: existingEvent?.vat_country_code || '',
		event_series_id: existingEvent?.event_series?.id || null,
		venue_id: existingEvent?.venue?.id || null,
		tags: existingEvent?.tags || [],
		logo: existingEvent?.logo || undefined,
		cover_art: existingEvent?.cover_art || undefined,
		organization_logo: organization.logo || undefined,
		organization_cover_art: organization.cover_art || undefined,
		location_maps_url: existingEvent?.location_maps_url || null,
		location_maps_embed: existingEvent?.location_maps_embed || null
	});

	// Schedule/timeline state. Rows are seeded once from the saved schedule,
	// anchored to the (initial) event start, and edited as absolute clock times.
	// `scheduleSessions` re-derives the offset payload against the CURRENT start;
	// handleSave persists it through the dedicated schedule endpoint.
	let scheduleRows = $state<ScheduleRow[]>(
		sessionsToRows(existingEvent?.schedule ?? [], formData.start || '')
	);
	const scheduleSessions = $derived(rowsToSessions(scheduleRows, formData.start || ''));
	const scheduleValid = $derived(scheduleRowsValid(scheduleRows));
	const faq = new FaqDraft(existingEvent?.faq);

	// A listing push, publish or sync is running (ListingCard keys them). Publishing navigates
	// away and would drop that operation's error, so the Listings tab holds Publish meanwhile.
	const listingOps = useIsMutating({ mutationKey: ['listing-op', existingEvent?.id] });
	const listingBusy = $derived(listingOps.current > 0);

	// Editor state (after formData so derived can reference it)
	let activeTab = $state<'details' | 'ticketing' | 'listings'>(initialTab ?? 'details');
	const isEditMode = $derived(!!existingEvent);
	const showTabs = $derived(isEditMode && !!formData.requires_ticket);
	let tabsEl = $state<HTMLDivElement | null>(null);

	// Create-mode prefill from `initialStart` / `initialEventSeriesId` (recurring-series
	// dashboard). First-mount + create-mode only; the latch keeps it idempotent.
	let hasSeededFromPrefill = $state(false);
	$effect(() => {
		if (existingEvent) return;
		if (hasSeededFromPrefill) return;
		hasSeededFromPrefill = true;
		const patch: Partial<typeof formData> = {};
		if (initialStart) {
			const converted = toDateTimeLocal(initialStart);
			if (converted) patch.start = converted;
		}
		if (initialEventSeriesId) {
			patch.event_series_id = initialEventSeriesId;
		}
		if (Object.keys(patch).length > 0) {
			formData = { ...formData, ...patch };
		}
	});

	// Scroll to tabs when arriving with initialTab from another page
	$effect(() => {
		if (initialTab && tabsEl) {
			requestAnimationFrame(() => {
				tabsEl?.scrollIntoView({ behavior: 'smooth', block: 'start' });
			});
		}
	});

	// Resources load after a token exists (cold hydration got 401s), until loaded once per event id.
	// A failed load retries on a reload (picks stay unsaved); a save drops it and it loads after.
	const hasToken = $derived(!!authStore.accessToken);
	let resourcesLoadedFor = $state<string | null>(null);
	$effect(() => {
		const id = existingEvent?.id;
		if (!id || !hasToken || isSaving || resourcesLoadedFor === id) return;
		let superseded = false; // a newer reload started: drop this reply
		eventpublicdetailsListResources({ path: { event_id: id } }).then((response) => {
			if (superseded || !response.data?.results) return;
			const ids = response.data.results.map((r) => r.id).filter((x): x is string => x != null);
			const m = mergeLoadedResources(ids, initialResourceIds, selectedResourceIds);
			selectedResourceIds = m.selected;
			initialResourceIds = m.saved;
			// The server list is not a user edit: it joins the baseline, the user's picks do not.
			if (baseline) baseline = { ...baseline, resourceIds: [...m.saved] };
			resourcesLoadedFor = id;
		});
		return () => (superseded = true);
	});
	$effect(() => {
		if (!existingEvent?.id || !hasToken) return;
		let superseded = false; // a newer reload started: drop this reply
		questionnaireListOrgQuestionnaires({
			query: { organization_id: organization.id, event_id: existingEvent.id }
		}).then((response) => {
			if (!superseded && response.data?.results) assignedQuestionnaires = response.data.results;
		});
		return () => (superseded = true);
	});

	// Location selection state
	let selectedCity = $state<CitySchema | null>(existingEvent?.city || orgCity || userCity || null);
	let selectedVenue = $state<VenueDetailSchema | null>(
		existingEvent?.venue ? (existingEvent.venue as VenueDetailSchema) : null
	);

	function handleCitySelect(city: CitySchema | null): void {
		selectedCity = city;
		formData = { ...formData, city_id: city?.id || null };
	}

	function handleVenueSelect(venue: VenueDetailSchema | null): void {
		formData = applyVenue(formData, venue, selectedVenue);
		selectedVenue = venue;
		if (venue?.city) selectedCity = venue.city;
		else if (!venue && formData.city_id == null) selectedCity = null;
	}

	let logoFile = $state<File | null>(null);
	let coverArtFile = $state<File | null>(null);
	let deleteLogo = $state(false);
	let deleteCoverArt = $state(false);

	// Validation errors
	let validationErrors = $state<Record<string, string>>({});

	// --- Unsaved-changes tracking ---
	function captureState(): DirtySnapshotInput {
		return {
			formData: $state.snapshot(formData),
			scheduleRows: $state.snapshot(scheduleRows),
			faqRows: faq.snapshot(),
			resourceIds: [...selectedResourceIds],
			logoFile,
			coverArtFile,
			deleteLogo,
			deleteCoverArt
		};
	}
	// Last-saved (or as-loaded) state; null until mount.
	let baseline = $state.raw<DirtySnapshotInput | null>(null);
	onMount(() => {
		baseline = captureState();
	});
	const isDirty = $derived(
		baseline !== null && buildDirtySnapshot(captureState()) !== buildDirtySnapshot(baseline)
	);

	// Section anchors for the nav; an incomplete schedule row (flagged by a failed
	// save) marks Date & time.
	let scheduleAttempted = $state(false);
	const sections = $derived(
		buildEditorSections(
			validationErrors,
			scheduleAttempted && !scheduleValid,
			faq.attempted && !faq.valid
		)
	);
	const TAB_LABELS = () => ({
		details: m['eventEditor.tabDetails'](),
		ticketing: m['eventEditor.tabTicketing'](),
		listings: m['eventEditor.tabListings']()
	});
	// Rail / chip-row entries for the sibling tabs. On Details they follow the
	// section links (Ticketing, Listings); elsewhere the full set shows where you are.
	const navTabs = $derived<NavTab[]>(
		showTabs
			? buildNavTabs(
					activeTab,
					TAB_LABELS(),
					Object.keys(validationErrors).length > 0 || (scheduleAttempted && !scheduleValid)
				)
			: []
	);
	function handleNavTab(value: string): void {
		void goToTab(value as 'details' | 'ticketing' | 'listings');
	}

	// Save lives on Details and Ticketing (event-level ticket settings); Listings saves its own rows.
	const showSave = $derived(!showTabs || activeTab !== 'listings');

	// --- Save flow (create / update) ---

	const { handleSave, handleCreateEvent } = createEventSave({
		orgVisibilityPrompt,
		get formData() {
			return formData;
		},
		get eventId() {
			return eventId;
		},
		set eventId(v) {
			eventId = v;
		},
		get isSaving() {
			return isSaving;
		},
		set isSaving(v) {
			isSaving = v;
		},
		get errorMessage() {
			return errorMessage;
		},
		set errorMessage(v) {
			errorMessage = v;
		},
		get validationErrors() {
			return validationErrors;
		},
		set validationErrors(v) {
			validationErrors = v;
		},
		faq,
		get scheduleAttempted() {
			return scheduleAttempted;
		},
		set scheduleAttempted(v) {
			scheduleAttempted = v;
		},
		get scheduleValid() {
			return scheduleValid;
		},
		get scheduleSessions() {
			return scheduleSessions;
		},
		get selectedResourceIds() {
			return selectedResourceIds;
		},
		get initialResourceIds() {
			return initialResourceIds;
		},
		set initialResourceIds(v) {
			initialResourceIds = v;
		},
		get etag() {
			return etag;
		},
		set etag(v) {
			etag = v;
		},
		get slugSaving() {
			return slugSaving;
		},
		get conflict() {
			return conflict;
		},
		set conflict(v) {
			conflict = v;
		},
		onImageStepSaved: (step, sent) => {
			if (step === 'deleteLogo') deleteLogo = false;
			else if (step === 'deleteCoverArt') deleteCoverArt = false;
			else if (step === 'logo') {
				if (logoFile === sent) logoFile = null;
			} else if (coverArtFile === sent) coverArtFile = null;
		},
		get initialTags() {
			return initialTags;
		},
		set initialTags(v) {
			initialTags = v;
		},
		get logoFile() {
			return logoFile;
		},
		get coverArtFile() {
			return coverArtFile;
		},
		get deleteLogo() {
			return deleteLogo;
		},
		get deleteCoverArt() {
			return deleteCoverArt;
		},
		get showTabs() {
			return showTabs;
		},
		get isEditMode() {
			return isEditMode;
		},
		get existingEvent() {
			return existingEvent;
		},
		get organization() {
			return organization;
		},
		queryClient,
		captureBaseline: (sent) => {
			// The saved state is what the save sent, not the live form: an edit made during the
			// save stays unsaved. It has no pending image work; a file picked during the save stays dirty.
			baseline = {
				...captureState(),
				formData: sent ?? $state.snapshot(formData),
				resourceIds: [...initialResourceIds],
				logoFile: null,
				coverArtFile: null,
				deleteLogo: false,
				deleteCoverArt: false
			};
		},
		handleTabChange
	});

	const CREATE_FORM_ID = 'create-event-form';

	function handleCreateSubmit(e: SubmitEvent): void {
		e.preventDefault();
		void handleCreateEvent();
	}

	// A resource added from the editor (#1402) is linked to the event by its create
	// call, so it joins the selection AND the saved state: it is not an unsaved change.
	function handleResourceCreated(id: string): void {
		if (selectedResourceIds.includes(id)) return;
		selectedResourceIds = [...selectedResourceIds, id];
		initialResourceIds = [...initialResourceIds, id];
		if (baseline) baseline = { ...baseline, resourceIds: [...baseline.resourceIds, id] };
	}

	// --- Form data update helpers ---

	const updateFormData: EditorUpdate = (updates) => {
		formData = { ...formData, ...updates };
	};

	const updateImages: ImageUpdate = (data) => {
		if (data.logo !== undefined) logoFile = data.logo;
		if (data.coverArt !== undefined) coverArtFile = data.coverArt;
		if (data.deleteLogo !== undefined) deleteLogo = data.deleteLogo;
		if (data.deleteCoverArt !== undefined) deleteCoverArt = data.deleteCoverArt;
	};

	// --- Tab URL sync ---

	/** Switch tab and bring the tab bar into view (rail entries / next-step card). */
	async function goToTab(value: 'details' | 'ticketing' | 'listings'): Promise<void> {
		handleTabChange(value);
		// Wait for the new panel to render before measuring.
		await tick();
		// Instant, not smooth: the new panel keeps loading and shifting height, which
		// cancels an in-flight smooth scroll (and this is a context switch, not a nudge).
		tabsEl?.scrollIntoView({ behavior: 'auto', block: 'start' });
	}

	function handleTabChange(value: string): void {
		activeTab = value as 'details' | 'ticketing' | 'listings';
		if (isEditMode) {
			const url = new URL(window.location.href);
			if (value === 'details') {
				url.searchParams.delete('tab');
			} else {
				url.searchParams.set('tab', value);
			}
			// eslint-disable-next-line svelte/no-navigation-without-resolve -- target is derived from the live page URL (base path already applied); resolve() cannot express search params
			goto(url.pathname + url.search, { replaceState: true, noScroll: true });
		}
	}
</script>

{#snippet glance()}
	<EventGlance
		name={formData.name}
		start={formData.start}
		end={formData.end}
		isOpenEnded={formData.is_open_ended ?? false}
		venueName={selectedVenue?.name}
		cityName={selectedCity?.name}
		visibility={formData.visibility}
		eventType={formData.event_type}
		requiresTicket={formData.requires_ticket ?? false}
	/>
{/snippet}

{#snippet sectionsView(mode: EditorMode)}
	<DetailsSections
		{formData}
		{validationErrors}
		{mode}
		{isEditMode}
		ticketingLocked={isEditMode}
		onUpdate={updateFormData}
		onUpdateImages={updateImages}
		{eventId}
		eventSlug={existingEvent?.slug}
		{organization}
		accessToken={authStore.accessToken ?? undefined}
		{eventSeries}
		questionnaires={assignedQuestionnaires}
		{selectedCity}
		{selectedVenue}
		onCitySelect={handleCitySelect}
		onVenueSelect={handleVenueSelect}
		savedMapsEmbed={existingEvent?.location_maps_embed ?? null}
		effectiveVatCountry={existingEvent?.effective_vat_country || ''}
		vatCountryMismatch={existingEvent?.vat_country_mismatch || false}
		{selectedResourceIds}
		onResourcesChange={(ids) => (selectedResourceIds = ids)}
		onResourceCreated={handleResourceCreated}
		bind:scheduleRows
		{faq}
		disabled={isSaving || slugSaving}
		status={existingEvent?.status}
		onEtag={(next) => (etag = next)}
		heldEtag={etag}
		onSlugConflict={() => (conflict = true)}
		onSlugPendingChange={(pending) => (slugSaving = pending)}
	/>
{/snippet}
{#snippet detailsMain()}
	{@render sectionsView('edit')}
	{#if showTabs}
		<NextStepCard onGo={() => void goToTab('ticketing')} />
	{/if}
{/snippet}

{#snippet ticketingMain()}
	{#if eventId}
		<TicketingStep
			{eventId}
			organizationId={organization.id}
			{canUseVereinPreset}
			organizationSlug={organization.slug}
			organizationStripeConnected={organization.is_stripe_connected}
			billingNeedsAttention={onlinePaymentSetup === 'needs-billing'}
			stripeEmail={organization.contact_email ?? ''}
			{isOwner}
			platformFees={platformFeeInfoFrom(organization)}
			orgVat={orgVatContextFrom(organization)}
			{formData}
			venueCapacity={selectedVenue?.capacity ?? null}
			onUpdate={updateFormData}
			onBack={() => handleTabChange('details')}
			onNext={() => handleSave(true)}
			standalone={false}
		/>
	{/if}
{/snippet}

{#snippet createMain()}
	<!-- Same section components as the editor, gated to the pre-creation fields. The
	     Create button lives in the rail (xl) / bottom bar and submits this form by id. -->
	<form id={CREATE_FORM_ID} onsubmit={handleCreateSubmit} novalidate>
		{@render sectionsView('create')}
	</form>
{/snippet}

<!-- Below xl the sticky bottom bar (up to two rows) overlays the form: a scroll margin keeps
     a focused field clear of it when the browser scrolls it into view. -->
<div class="space-y-6 [&_*]:scroll-mb-36 xl:[&_*]:scroll-mb-0">
	{#if conflict}
		<StaleEventBar />
	{/if}
	<!-- Error message -->
	{#if errorMessage}
		<div
			class="rounded-md bg-destructive/10 p-4 text-destructive"
			role="alert"
			aria-live="assertive"
		>
			<p class="font-semibold">{m['eventWizard.error']()}</p>
			<p class="mt-1 text-sm">{errorMessage}</p>
		</div>
	{/if}

	{#if !isEditMode}
		<!-- CREATION MODE: essentials with their own form (and create button) first -->
		<EditorShell
			main={createMain}
			{glance}
			{sections}
			showNav={false}
			railSave={true}
			saveMode="create"
			formId={CREATE_FORM_ID}
			{isSaving}
			{isDirty}
		/>
		<SaveBar variant="bar" mode="create" formId={CREATE_FORM_ID} class="xl:hidden" {isSaving} />
	{:else if showTabs}
		<!-- Tabs (only for ticketed events in edit mode) -->
		<div bind:this={tabsEl} class="scroll-mt-[var(--admin-sticky-top)]"></div>
		<Tabs.Root value={activeTab} onValueChange={handleTabChange}>
			<EditorTabList />

			<Tabs.Content value="details">
				<EditorShell
					main={detailsMain}
					{glance}
					{sections}
					showNav={true}
					{navTabs}
					onNavTab={handleNavTab}
					railSave={true}
					{isSaving}
					{isDirty}
					disabled={slugSaving}
					onSave={() => handleSave(false)}
					onSaveAndExit={() => handleSave(true)}
					{previewHref}
					{onPublish}
					{publishing}
				/>
			</Tabs.Content>

			<Tabs.Content value="ticketing">
				<EditorShell
					main={ticketingMain}
					{glance}
					sections={[]}
					showNav={true}
					{navTabs}
					onNavTab={handleNavTab}
					railSave={true}
					{isSaving}
					{isDirty}
					disabled={slugSaving}
					onSave={() => handleSave(false)}
					onSaveAndExit={() => handleSave(true)}
					{previewHref}
					{onPublish}
					{publishing}
				/>
			</Tabs.Content>
			<Tabs.Content value="listings">
				<EditorSectionNav
					sections={[]}
					variant="chips"
					tabs={navTabs}
					onTab={handleNavTab}
					class="mb-6"
				/>
				<!-- A draft keeps Preview + Publish in reach on this tab (#1416): the xl rail here,
				     the bottom bar below xl. Save stays hidden: Listings saves its own rows. -->
				<div class={onPublish ? 'grid gap-8 xl:grid-cols-[minmax(0,48rem)_18rem]' : undefined}>
					<div class="min-w-0">
						{#if eventId && existingEvent}
							<ListingsStep
								{eventId}
								organizationSlug={organization.slug}
								event={existingEvent}
								{isOwner}
							/>
						{/if}
					</div>
					{#if onPublish}
						<aside
							class="hidden xl:sticky xl:block xl:self-start"
							style="top: calc(var(--admin-sticky-top) + 1.5rem)"
						>
							<SaveBar
								variant="rail"
								showSave={false}
								{isSaving}
								{isDirty}
								{previewHref}
								{onPublish}
								publishing={publishing || listingBusy}
							/>
						</aside>
					{/if}
				</div>
			</Tabs.Content>
		</Tabs.Root>
	{:else}
		<!-- Non-ticketed: Details + Resources directly -->
		<EditorShell
			main={detailsMain}
			{glance}
			{sections}
			showNav={true}
			railSave={true}
			{isSaving}
			{isDirty}
			disabled={slugSaving}
			onSave={() => handleSave(false)}
			onSaveAndExit={() => handleSave(true)}
			{previewHref}
			{onPublish}
			{publishing}
		/>
	{/if}

	{#if isEditMode && showSave}
		<SaveBar
			variant="bar"
			class="xl:hidden"
			{isSaving}
			{isDirty}
			disabled={slugSaving}
			onSave={() => handleSave(false)}
			onSaveAndExit={() => handleSave(true)}
			{previewHref}
			{onPublish}
			{publishing}
		/>
	{:else if isEditMode && onPublish}
		<SaveBar
			variant="bar"
			class="xl:hidden"
			showSave={false}
			{isSaving}
			{isDirty}
			{previewHref}
			{onPublish}
			publishing={publishing || listingBusy}
		/>
	{/if}
	<OrgVisibilityPublishDialog prompt={orgVisibilityPrompt} />
</div>
