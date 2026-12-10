<script lang="ts">
	import * as m from '$lib/paraglide/messages.js';
	import { createMutation, createQuery, useQueryClient } from '@tanstack/svelte-query';
	import { Dialog, DialogContent, DialogHeader, DialogTitle } from '$lib/components/ui/dialog';
	import { Button } from '$lib/components/ui/button';
	import { Input } from '$lib/components/ui/input';
	import { Label } from '$lib/components/ui/label';
	import { Textarea } from '$lib/components/ui/textarea';
	import { AlertTriangle, FileText, Loader2 } from '@lucide/svelte';
	import { toast } from 'svelte-sonner';
	import {
		organizationadminrecurringeventsGetSeriesTemplateEvent,
		organizationadminrecurringeventsUpdateTemplate
	} from '$lib/api/generated/sdk.gen';
	import type {
		EventDetailSchema,
		EventSeriesRecurrenceDetailSchema,
		EventType,
		PropagateScope,
		TemplateEditSchema,
		Visibility
	} from '$lib/api/generated/types.gen';
	import { invalidateSeries } from '$lib/queries/event-series';
	import { formatEventDate } from '$lib/utils/date';
	import TemplateLockedFields from './TemplateLockedFields.svelte';
	import EventVisibilityFields from '$lib/components/events/admin/EventVisibilityFields.svelte';
	import {
		diffVisibilitySettings,
		resolveVisibilitySettings,
		VISIBILITY_DEFAULTS,
		type ResolvedVisibilitySettings
	} from '$lib/utils/event-visibility';
	import {
		buildAttendanceTogglesAfterPronoun,
		buildAttendanceTogglesBeforePronoun,
		buildCapacityToggles,
		buildPropagateOptions,
		type PropagateOption,
		type TemplateFlagKey,
		type TemplateToggleConfig
	} from './template-edit-fields';

	interface Props {
		open: boolean;
		series: EventSeriesRecurrenceDetailSchema;
		organizationSlug: string;
		accessToken: string | null;
		onClose: () => void;
	}

	let { open = $bindable(), series, organizationSlug, accessToken, onClose }: Props = $props();

	const queryClient = useQueryClient();

	const templateId = $derived(series.template_event?.id ?? null);

	// Narrow flow: form → propagation picker. Submit fires from the picker.
	type Step = 'form' | 'propagate';
	let step = $state<Step>('form');
	let propagateScope = $state<PropagateScope>('future_unmodified');

	// Editable form state. Initial values get seeded from the full event once
	// the lazy query resolves (see the effect below).
	let name = $state<string>('');
	let description = $state<string>('');
	let invitationMessage = $state<string>('');
	let eventType = $state<EventType>('public');
	let visibility = $state<Visibility>('public');
	let address = $state<string>('');
	let maxAttendees = $state<number | null>(null);
	let maxTicketsPerUser = $state<number | null>(null);
	// Grouped boolean flags. A single reactive object lets us drive the toggle
	// rows off a small config array below rather than duplicating identical
	// markup per field.
	const flags = $state<Record<TemplateFlagKey, boolean>>({
		waitlist_open: false,
		require_ticket_names: true,
		requires_full_profile: false,
		potluck_open: false,
		accept_invitation_requests: false,
		accept_rsvp_notes: false,
		can_attend_without_login: false,
		is_open_ended: false
	});

	// Attendance-visibility toggles. Kept outside `flags` because they are a
	// nested object on the wire (and merged sub-key-wise by the backend), not
	// three sibling booleans.
	let visibilitySettings = $state<ResolvedVisibilitySettings>({ ...VISIBILITY_DEFAULTS });

	// Original snapshot for dirty-tracking. The backend rejects unknown fields
	// (`additionalProperties=false`) — sending only changed fields is the
	// cheapest way to respect that contract.
	let original = $state<EventDetailSchema | null>(null);

	let errorBanner = $state<string | null>(null);

	// Lazy fetch: only runs while the dialog is open and the series has a
	// template_event. MinimalEventSchema on the admin detail only carries
	// id/name/start/end; the TemplateEditSchema surface needs visibility,
	// capacity, toggles, etc., which only EventDetailSchema provides.
	// Templates are filtered out by the public `/events/{event_id}` endpoint's
	// visibility queryset (is_template=False), so we use the dedicated
	// org-admin path that returns the full schema gated on edit_event_series.
	const templateQuery = createQuery<EventDetailSchema>(() => ({
		queryKey: ['event-series-template', organizationSlug, series.id],
		queryFn: async () => {
			if (!templateId) throw new Error('No template event on this series');
			const response = await organizationadminrecurringeventsGetSeriesTemplateEvent({
				path: { slug: organizationSlug, series_id: series.id },
				headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : undefined
			});
			if (response.error || !response.data) throw new Error('Failed to load template');
			return response.data;
		},
		enabled: open && !!templateId
	}));

	// Seed form state the first time the template loads (or when the template
	// id changes under a re-open). We never overwrite in-flight edits — the
	// guard keys off the id to avoid clobbering the user's typing if the query
	// refetches on background invalidation.
	$effect(() => {
		if (!open) return;
		const t = templateQuery.data;
		if (!t) return;
		if (original?.id === t.id) return;
		name = t.name;
		description = t.description ?? '';
		invitationMessage = t.invitation_message ?? '';
		eventType = t.event_type;
		visibility = t.visibility;
		address = t.address ?? '';
		maxAttendees = t.max_attendees ?? null;
		maxTicketsPerUser = t.max_tickets_per_user ?? null;
		flags.waitlist_open = !!t.waitlist_open;
		flags.require_ticket_names = !!t.require_ticket_names;
		flags.requires_full_profile = !!t.requires_full_profile;
		flags.potluck_open = !!t.potluck_open;
		flags.accept_invitation_requests = !!t.accept_invitation_requests;
		flags.accept_rsvp_notes = !!t.accept_rsvp_notes;
		flags.can_attend_without_login = !!t.can_attend_without_login;
		flags.is_open_ended = !!t.is_open_ended;
		visibilitySettings = resolveVisibilitySettings(t.visibility_settings);
		original = t;
	});

	// Reset step + snapshot when the dialog closes. Re-opening re-fetches and
	// re-seeds so stale edits never leak between opens.
	$effect(() => {
		if (open) return;
		step = 'form';
		propagateScope = 'future_unmodified';
		original = null;
		errorBanner = null;
	});

	// Empty, 0, negative and fractional all mean "no limit" (as in the event editor).
	const toWholePositiveOrNull = (n: number | null): number | null =>
		n !== null && Number.isSafeInteger(n) && n > 0 ? n : null;

	// Derived dirty-tracking. Only changed fields are included in the payload —
	// respects `additionalProperties=false` and keeps propagation traffic
	// scoped to what actually changed.
	const diff = $derived.by<TemplateEditSchema>(() => {
		const d: TemplateEditSchema = {};
		if (!original) return d;
		const descriptionVal = description.trim() || null;
		const invitationVal = invitationMessage.trim() || null;
		const addressVal = address.trim() || null;
		const maxAttendeesNum = maxAttendees;
		const maxTicketsNum = toWholePositiveOrNull(maxTicketsPerUser);

		if (name.trim() !== original.name) d.name = name.trim();
		if (descriptionVal !== (original.description ?? null)) d.description = descriptionVal;
		if (invitationVal !== (original.invitation_message ?? null))
			d.invitation_message = invitationVal;
		if (eventType !== original.event_type) d.event_type = eventType;
		if (visibility !== original.visibility) d.visibility = visibility;
		if (addressVal !== (original.address ?? null)) d.address = addressVal;

		const origMax = typeof original.max_attendees === 'number' ? original.max_attendees : null;
		if (maxAttendeesNum !== origMax) d.max_attendees = maxAttendeesNum;
		// Normalise the original too, so a stored 0 is not rewritten to null by an unrelated edit.
		const origMaxT = toWholePositiveOrNull(original.max_tickets_per_user ?? null);
		if (maxTicketsNum !== origMaxT) d.max_tickets_per_user = maxTicketsNum;

		if (flags.waitlist_open !== !!original.waitlist_open) d.waitlist_open = flags.waitlist_open;
		if (flags.require_ticket_names !== !!original.require_ticket_names)
			d.require_ticket_names = flags.require_ticket_names;
		if (flags.requires_full_profile !== !!original.requires_full_profile)
			d.requires_full_profile = flags.requires_full_profile;
		if (flags.potluck_open !== !!original.potluck_open) d.potluck_open = flags.potluck_open;
		if (flags.accept_invitation_requests !== !!original.accept_invitation_requests)
			d.accept_invitation_requests = flags.accept_invitation_requests;
		if (flags.accept_rsvp_notes !== !!original.accept_rsvp_notes)
			d.accept_rsvp_notes = flags.accept_rsvp_notes;
		if (flags.can_attend_without_login !== !!original.can_attend_without_login)
			d.can_attend_without_login = flags.can_attend_without_login;
		if (flags.is_open_ended !== !!original.is_open_ended) d.is_open_ended = flags.is_open_ended;

		// Sub-key patch only. The backend merges `visibility_settings` toggle by
		// toggle, so an unchanged toggle is best left out entirely; an empty patch
		// omits the field rather than sending `{}` or `null`. (`TemplateEditSchema`
		// would accept `null` as "no change", but `EventEditSchema` 422s on it —
		// never emitting one keeps both paths honest.)
		const visibilityPatch = diffVisibilitySettings(
			original.visibility_settings,
			visibilitySettings
		);
		if (Object.keys(visibilityPatch).length > 0) d.visibility_settings = visibilityPatch;

		return d;
	});

	// Config-driven toggle rows — replaces the near-identical markup blocks
	// that otherwise ran up against the file-length gate. Each entry pairs a
	// form field with the i18n key of its label and its Playwright testid.
	// The configs live in ./template-edit-fields.ts for the same reason.
	// `$derived` so the labels track the active locale rather than the locale at
	// component init.
	const capacityToggles: TemplateToggleConfig[] = $derived(buildCapacityToggles());
	// Split around the pronoun-distribution checkbox, which now lives in
	// `visibility_settings` rather than the flat `flags` record and is hand-
	// rendered below rather than driven by the generic config array — see
	// template-edit-fields.ts for why. The split preserves its original
	// position in the Attendance section.
	const attendanceTogglesBeforePronoun: TemplateToggleConfig[] = $derived(
		buildAttendanceTogglesBeforePronoun()
	);
	const attendanceTogglesAfterPronoun: TemplateToggleConfig[] = $derived(
		buildAttendanceTogglesAfterPronoun()
	);
	const propagateOptions: PropagateOption[] = $derived(buildPropagateOptions());

	const hasChanges = $derived(Object.keys(diff).length > 0);

	// --- Mutation ---

	const updateMutation = createMutation(() => ({
		mutationFn: async () => {
			if (!accessToken) throw new Error(m['eventEditPage.error_notAuthenticated']());
			const response = await organizationadminrecurringeventsUpdateTemplate({
				path: { slug: organizationSlug, series_id: series.id },
				query: { propagate: propagateScope },
				body: diff,
				headers: { Authorization: `Bearer ${accessToken}` }
			});
			if (response.error) {
				const payload = response.error as Record<string, unknown>;
				throw new Error(extractErrorMessage(payload));
			}
			return response.data;
		},
		onSuccess: async () => {
			await invalidateSeries(queryClient, organizationSlug, series.id);
			await queryClient.invalidateQueries({
				queryKey: ['event-series-template', organizationSlug, series.id]
			});
			toast.success(m['recurringEvents.templateDialog.savedToast']());
			onClose();
		},
		onError: (err: Error) => {
			errorBanner = err.message || m['recurringEvents.templateDialog.errorToast']();
			toast.error(errorBanner);
		}
	}));

	function extractErrorMessage(payload: Record<string, unknown>): string {
		if (typeof payload.detail === 'string') return payload.detail;
		if (payload.errors && typeof payload.errors === 'object' && !Array.isArray(payload.errors)) {
			const first = Object.values(payload.errors as Record<string, unknown>)[0];
			if (typeof first === 'string') return first;
			if (Array.isArray(first) && typeof first[0] === 'string') return first[0];
		}
		return m['recurringEvents.templateDialog.errorToast']();
	}

	// --- Handlers ---

	function handleContinue(): void {
		errorBanner = null;
		if (!hasChanges) {
			toast.info(m['recurringEvents.templateDialog.noChangesToast']());
			return;
		}
		step = 'propagate';
	}

	function handleBackToForm(): void {
		step = 'form';
	}

	function handleApply(): void {
		errorBanner = null;
		updateMutation.mutate();
	}

	function handleClose(): void {
		if (updateMutation.isPending) return;
		onClose();
	}

	// --- Derived display strings ---

	const startDisplay = $derived(original ? formatEventDate(original.start) : '—');
	const endDisplay = $derived(original ? formatEventDate(original.end) : '—');
	const rsvpBeforeDisplay = $derived(
		original?.rsvp_before ? formatEventDate(original.rsvp_before) : '—'
	);
	const applyBeforeDisplay = $derived(
		original?.apply_before ? formatEventDate(original.apply_before) : '—'
	);
	const isLoading = $derived(open && !!templateId && !original && templateQuery.isLoading);
	const loadFailed = $derived(
		open && !!templateId && !original && !templateQuery.isLoading && templateQuery.isError
	);
	const dialogTitle = $derived(
		step === 'propagate'
			? m['recurringEvents.templateDialog.propagate.heading']()
			: m['recurringEvents.templateDialog.title']()
	);
</script>

{#snippet toggleRow(t: TemplateToggleConfig)}
	<label
		class="flex cursor-pointer items-center gap-3 rounded-md border border-input p-3 transition-colors hover:bg-accent"
	>
		<input
			type="checkbox"
			bind:checked={flags[t.key]}
			disabled={updateMutation.isPending}
			class="h-4 w-4 rounded border-input text-primary focus:ring-2 focus:ring-ring"
			data-testid={t.testid}
		/>
		<div class="flex-1 text-sm font-medium">{t.label}</div>
	</label>
{/snippet}

{#snippet propagateCard(opt: PropagateOption)}
	{@const selected = propagateScope === opt.scope}
	<label
		class="flex cursor-pointer items-start gap-3 rounded-md border p-4 transition-colors {opt.destructive
			? 'hover:bg-destructive/5'
			: 'hover:bg-accent'} {selected
			? opt.destructive
				? 'border-destructive ring-2 ring-destructive ring-offset-2'
				: 'border-primary ring-2 ring-ring ring-offset-2'
			: opt.destructive
				? 'border-destructive/40'
				: 'border-input'}"
	>
		<input
			type="radio"
			name="propagate-scope"
			value={opt.scope}
			bind:group={propagateScope}
			disabled={updateMutation.isPending}
			class="mt-1 h-4 w-4 {opt.destructive
				? 'text-destructive focus:ring-destructive'
				: 'text-primary focus:ring-ring'} focus:ring-2"
			data-testid={opt.testid}
		/>
		<div class="flex-1 space-y-1">
			<div
				class="flex items-center gap-2 text-sm font-medium {opt.destructive
					? 'text-destructive'
					: ''}"
			>
				{#if opt.destructive}
					<AlertTriangle class="h-4 w-4" aria-hidden="true" />
				{/if}
				{opt.title}
				{#if opt.recommended}
					<span
						class="inline-flex items-center rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-primary"
					>
						{m['recurringEvents.templateDialog.propagate.futureUnmodified.recommendedBadge']()}
					</span>
				{/if}
			</div>
			<p class="text-xs text-muted-foreground">{opt.body}</p>
		</div>
	</label>
{/snippet}

{#snippet errorBox()}
	{#if errorBanner}
		<div
			class="mt-4 rounded-md border border-destructive bg-destructive/10 p-3 text-sm text-destructive"
			role="alert"
			data-testid="template-edit-error"
		>
			{errorBanner}
		</div>
	{/if}
{/snippet}

<Dialog bind:open onOpenChange={(isOpen) => !isOpen && handleClose()}>
	<DialogContent class="max-h-[90vh] max-w-2xl overflow-y-auto" data-testid="template-edit-dialog">
		<DialogHeader>
			<DialogTitle class="flex items-center gap-2">
				<FileText class="h-5 w-5" aria-hidden="true" />
				{dialogTitle}
			</DialogTitle>
		</DialogHeader>

		{#if isLoading}
			<div
				class="flex items-center justify-center gap-2 py-12 text-sm text-muted-foreground"
				data-testid="template-edit-loading"
			>
				<Loader2 class="h-4 w-4 animate-spin" aria-hidden="true" />
				{m['recurringEvents.templateDialog.loading']()}
			</div>
		{:else if loadFailed}
			<div
				class="mt-4 flex items-start gap-3 rounded-md border border-destructive bg-destructive/10 p-3 text-sm text-destructive"
				role="alert"
				data-testid="template-edit-load-error"
			>
				<AlertTriangle class="mt-0.5 h-4 w-4 flex-shrink-0" aria-hidden="true" />
				<p>{m['recurringEvents.templateDialog.loadError']()}</p>
			</div>
			<div class="mt-4 flex justify-end">
				<Button type="button" variant="outline" onclick={handleClose}>
					{m['recurringEvents.templateDialog.buttons.cancel']()}
				</Button>
			</div>
		{:else if original}
			{#if step === 'form'}
				<p class="mt-2 text-sm text-muted-foreground">
					{m['recurringEvents.templateDialog.description']()}
				</p>

				<div class="mt-6 space-y-8">
					<!-- Details -->
					<section class="space-y-4">
						<h3 class="text-sm font-semibold">
							{m['recurringEvents.templateDialog.sections.details']()}
						</h3>
						<div class="space-y-2">
							<Label for="template-name">
								{m['recurringEvents.templateDialog.fields.nameLabel']()}
							</Label>
							<Input
								id="template-name"
								type="text"
								bind:value={name}
								placeholder={m['recurringEvents.templateDialog.fields.namePlaceholder']()}
								maxlength={150}
								disabled={updateMutation.isPending}
								data-testid="template-edit-name"
							/>
						</div>
						<div class="space-y-2">
							<Label for="template-description">
								{m['recurringEvents.templateDialog.fields.descriptionLabel']()}
							</Label>
							<Textarea
								id="template-description"
								bind:value={description}
								placeholder={m['recurringEvents.templateDialog.fields.descriptionPlaceholder']()}
								rows={4}
								disabled={updateMutation.isPending}
								data-testid="template-edit-description"
							/>
						</div>
						<div class="space-y-2">
							<Label for="template-invitation-message">
								{m['recurringEvents.templateDialog.fields.invitationMessageLabel']()}
							</Label>
							<Textarea
								id="template-invitation-message"
								bind:value={invitationMessage}
								placeholder={m[
									'recurringEvents.templateDialog.fields.invitationMessagePlaceholder'
								]()}
								rows={3}
								disabled={updateMutation.isPending}
								data-testid="template-edit-invitation-message"
							/>
						</div>
					</section>

					<!-- Visibility & access -->
					<section class="space-y-4 border-t border-border pt-6">
						<h3 class="text-sm font-semibold">
							{m['recurringEvents.templateDialog.sections.visibility']()}
						</h3>
						<div class="space-y-2">
							<Label for="template-visibility">
								{m['recurringEvents.templateDialog.fields.visibilityLabel']()}
							</Label>
							<select
								id="template-visibility"
								bind:value={visibility}
								disabled={updateMutation.isPending}
								class="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm transition-colors focus:border-ring focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
								data-testid="template-edit-visibility"
							>
								<option value="public">{m['SFwESEssentialsStep.public']()}</option>
								<option value="unlisted">{m['SFwESEssentialsStep.unlisted']()}</option>
								<option value="private">{m['SFwESEssentialsStep.private']()}</option>
								<option value="members-only">{m['SFwESEssentialsStep.membersOnly']()}</option>
								<option value="staff-only">{m['SFwESEssentialsStep.staffOnly']()}</option>
							</select>
						</div>
						<div class="space-y-2">
							<Label for="template-event-type">
								{m['recurringEvents.templateDialog.fields.eventTypeLabel']()}
							</Label>
							<select
								id="template-event-type"
								bind:value={eventType}
								disabled={updateMutation.isPending}
								class="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm transition-colors focus:border-ring focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
								data-testid="template-edit-event-type"
							>
								<option value="public">{m['SFwESEssentialsStep.everyoneCanAttend']()}</option>
								<option value="private">{m['SFwESEssentialsStep.onlyInvitedPeople']()}</option>
								<option value="members-only">
									{m['SFwESEssentialsStep.onlyOrganizationMembers']()}
								</option>
							</select>
						</div>
					</section>

					<!-- Location -->
					<section class="space-y-4 border-t border-border pt-6">
						<h3 class="text-sm font-semibold">
							{m['recurringEvents.templateDialog.sections.location']()}
						</h3>
						<div class="space-y-2">
							<Label for="template-address">
								{m['recurringEvents.templateDialog.fields.addressLabel']()}
							</Label>
							<Input
								id="template-address"
								type="text"
								bind:value={address}
								placeholder={m['recurringEvents.templateDialog.fields.addressPlaceholder']()}
								disabled={updateMutation.isPending}
								data-testid="template-edit-address"
							/>
							<p class="text-xs text-muted-foreground">
								{m['recurringEvents.templateDialog.fields.addressHelper']()}
							</p>
						</div>
						<div class="space-y-2">
							<Label for="template-address-visibility">
								{m['recurringEvents.templateDialog.fields.addressVisibilityLabel']()}
							</Label>
							<select
								id="template-address-visibility"
								bind:value={visibilitySettings.address_visibility}
								disabled={updateMutation.isPending}
								class="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm transition-colors focus:border-ring focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
								data-testid="template-edit-address-visibility"
								aria-describedby="template-address-visibility-hint"
							>
								<option value="public">{m['detailsStep.addressVisibilityPublic']()}</option>
								<option value="unlisted">{m['SFwESEssentialsStep.unlisted']()}</option>
								<option value="members-only">
									{m['detailsStep.addressVisibilityMembersOnly']()}
								</option>
								<option value="attendees-only">
									{m['detailsStep.addressVisibilityAttendeesOnly']()}
								</option>
								<option value="private">{m['detailsStep.addressVisibilityPrivate']()}</option>
								<option value="staff-only">{m['SFwESEssentialsStep.staffOnly']()}</option>
							</select>
							<p
								class="text-xs text-muted-foreground"
								id="template-address-visibility-hint"
								data-testid="template-edit-address-visibility-hint"
							>
								{m['detailsStep.addressVisibilityHint']()}
								{#if templateQuery.data?.venue}<span data-testid="template-edit-venue-public-note">
										{m['recurringEvents.templateDialog.fields.venuePublicNote']({
											venue: templateQuery.data.venue.name
										})}
									</span>{/if}
							</p>
						</div>
					</section>

					<!-- Capacity & tickets -->
					<section class="space-y-4 border-t border-border pt-6">
						<h3 class="text-sm font-semibold">
							{m['recurringEvents.templateDialog.sections.capacity']()}
						</h3>
						<div class="space-y-2">
							<Label for="template-max-attendees">
								{m['recurringEvents.templateDialog.fields.maxAttendeesLabel']()}
							</Label>
							<Input
								id="template-max-attendees"
								type="number"
								min="0"
								bind:value={maxAttendees}
								disabled={updateMutation.isPending}
								data-testid="template-edit-max-attendees"
							/>
							<p class="text-xs text-muted-foreground">
								{m['recurringEvents.templateDialog.fields.maxAttendeesHelper']()}
							</p>
						</div>
						<div class="space-y-2">
							<Label for="template-max-tickets-per-user">
								{m['recurringEvents.templateDialog.fields.maxTicketsPerUserLabel']()}
							</Label>
							<Input
								id="template-max-tickets-per-user"
								type="number"
								min="1"
								bind:value={maxTicketsPerUser}
								disabled={updateMutation.isPending}
								data-testid="template-edit-max-tickets-per-user"
							/>
							<p class="text-xs text-muted-foreground">
								{m['recurringEvents.templateDialog.fields.maxTicketsPerUserHelper']()}
							</p>
						</div>
						{#each capacityToggles as t (t.key)}
							{@render toggleRow(t)}
						{/each}
					</section>

					<!-- Attendance -->
					<section class="space-y-4 border-t border-border pt-6">
						<h3 class="text-sm font-semibold">
							{m['recurringEvents.templateDialog.sections.attendance']()}
						</h3>
						{#each attendanceTogglesBeforePronoun as t (t.key)}
							{@render toggleRow(t)}
						{/each}
						<label
							class="flex cursor-pointer items-center gap-3 rounded-md border border-input p-3 transition-colors hover:bg-accent"
						>
							<input
								type="checkbox"
								bind:checked={visibilitySettings.show_pronoun_distribution}
								disabled={updateMutation.isPending}
								class="h-4 w-4 rounded border-input text-primary focus:ring-2 focus:ring-ring"
								data-testid="template-edit-public-pronoun-distribution"
							/>
							<div class="flex-1 text-sm font-medium">
								{m['recurringEvents.templateDialog.toggles.publicPronounDistribution']()}
							</div>
						</label>
						{#each attendanceTogglesAfterPronoun as t (t.key)}
							{@render toggleRow(t)}
						{/each}
					</section>

					<!-- Attendance visibility -->
					<section class="space-y-4 border-t border-border pt-6">
						<h3 class="text-sm font-semibold">{m['eventVisibility.title']()}</h3>
						<EventVisibilityFields
							settings={visibilitySettings}
							disabled={updateMutation.isPending}
							idPrefix="template-visibility"
							onChange={(next) => (visibilitySettings = { ...visibilitySettings, ...next })}
						/>
					</section>

					<TemplateLockedFields
						{startDisplay}
						{endDisplay}
						{rsvpBeforeDisplay}
						{applyBeforeDisplay}
					/>
				</div>

				{@render errorBox()}

				<div
					class="mt-6 flex flex-col-reverse gap-2 border-t border-border pt-4 sm:flex-row sm:justify-end"
				>
					<Button
						type="button"
						variant="outline"
						onclick={handleClose}
						disabled={updateMutation.isPending}
						data-testid="template-edit-cancel"
					>
						{m['recurringEvents.templateDialog.buttons.cancel']()}
					</Button>
					<Button
						type="button"
						onclick={handleContinue}
						disabled={!hasChanges || updateMutation.isPending}
						data-testid="template-edit-continue"
					>
						{m['recurringEvents.templateDialog.buttons.continueToPropagate']()}
					</Button>
				</div>
			{:else}
				<!-- Step 2: Propagation picker -->
				<p class="mt-2 text-sm text-muted-foreground">
					{m['recurringEvents.templateDialog.propagate.heading']()}
				</p>

				<div
					class="mt-6 space-y-3"
					role="radiogroup"
					aria-label={m['recurringEvents.templateDialog.propagate.heading']()}
				>
					{#each propagateOptions as opt (opt.scope)}
						{@render propagateCard(opt)}
					{/each}
				</div>

				{@render errorBox()}

				<div
					class="mt-6 flex flex-col-reverse gap-2 border-t border-border pt-4 sm:flex-row sm:justify-end"
				>
					<Button
						type="button"
						variant="outline"
						onclick={handleBackToForm}
						disabled={updateMutation.isPending}
						data-testid="template-edit-back"
					>
						{m['recurringEvents.templateDialog.buttons.backToForm']()}
					</Button>
					<Button
						type="button"
						variant={propagateScope === 'all_future' ? 'destructive' : 'default'}
						onclick={handleApply}
						disabled={updateMutation.isPending}
						data-testid="template-edit-apply"
					>
						{#if updateMutation.isPending}
							<Loader2 class="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
							{m['recurringEvents.templateDialog.buttons.applying']()}
						{:else}
							{m['recurringEvents.templateDialog.buttons.apply']()}
						{/if}
					</Button>
				</div>
			{/if}
		{/if}
	</DialogContent>
</Dialog>
