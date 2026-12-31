<script lang="ts">
	import * as m from '$lib/paraglide/messages.js';
	import type { OrganizationQuestionnaireInListSchema } from '$lib/api/generated';
	import { AlertTriangle, Eye, Users } from '@lucide/svelte';
	import AdmissionScreeningSection from '../../AdmissionScreeningSection.svelte';
	import EventQuestionnaireAssignmentModal from '../../EventQuestionnaireAssignmentModal.svelte';
	import EditorSection from './EditorSection.svelte';
	import EditorSubGroup from './EditorSubGroup.svelte';
	import RadioTileGroup, { type RadioTileOption } from './RadioTileGroup.svelte';
	import AccessExplanation from './AccessExplanation.svelte';
	import AccessGuideLink from '$lib/components/guides/AccessGuideLink.svelte';
	import TicketingModeField from './TicketingModeField.svelte';
	import AcceptGuestQuestionnairesField from '../../AcceptGuestQuestionnairesField.svelte';
	import type { EditorFormData, EditorMode, EditorUpdate } from '../types';
	import AdminWarningList from '$lib/components/admin-warnings/AdminWarningList.svelte';
	import { compactWarnings, withFix, withLink } from '$lib/utils/admin-warnings/types';
	import { resolve } from '$app/paths';
	import {
		membersOnlyEventUnreachable,
		saleStopsWarning
	} from '$lib/utils/admin-warnings/event-access';
	import { createQuery } from '@tanstack/svelte-query';
	import { liveListingsQueryOptions } from '$lib/queries/live-listings';
	import {
		hasAdmissionQuestionnaire,
		saleBlock,
		stopsSale,
		type AccessState
	} from '$lib/utils/sale-stop';
	import {
		guestFullProfileWarning,
		guestNeedsInvitationWarning,
		hiddenOpenEventWarning,
		invitationRequestsIgnoredWarning,
		invitationRequestsOffWarning
	} from '$lib/utils/admin-warnings/event';

	interface Props {
		formData: EditorFormData;
		/** `create` stops after the ticketing choice; `edit` adds admission and guest access. */
		mode: EditorMode;
		/** True once the event exists: ticketing mode is a read-only statement. */
		ticketingLocked: boolean;
		onUpdate: EditorUpdate;
		questionnaires?: OrganizationQuestionnaireInListSchema[];
		/** Linked through the event series: they gate guests too, but are not assigned here. */
		seriesQuestionnaires?: OrganizationQuestionnaireInListSchema[];
		/** False while questionnaires load, so warnings that arrive with them are not announced. */
		questionnairesReady?: boolean;
		eventId?: string | null;
		organizationId?: string;
		organizationSlug?: string;
		accessToken?: string;
		/** Saved event status. Unset in create mode, which switches the hidden-open-event hint off. */
		status?: string;
		/** The event as last saved: a change from it may stop an outside sale. */
		savedAccess?: AccessState;
		/** From the organization; unset = unknown (no members-only hint). */
		acceptMembershipRequests?: boolean;
	}

	const {
		formData,
		mode,
		ticketingLocked,
		onUpdate,
		questionnaires = [],
		seriesQuestionnaires = [],
		questionnairesReady = true,
		eventId = null,
		organizationId = '',
		organizationSlug = '',
		accessToken = '',
		status,
		savedAccess,
		acceptMembershipRequests
	}: Props = $props();

	let isQuestionnaireModalOpen = $state(false);

	const fixAllowRequests = () => m['adminWarnings.fixAllowInvitationRequests']();
	const fixEventType = () => m['adminWarnings.fixEventType']();
	const fixVisibility = () => m['adminWarnings.fixVisibility']();
	const fixFullProfile = () => m['adminWarnings.fixRequireFullProfile']();
	const fixGuest = () => m['adminWarnings.fixGuestAttendance']();

	// The event with the unsaved changes; the questionnaires are those of the picked series (#1597).
	const unsaved = $derived(
		savedAccess && {
			...savedAccess,
			event_type: formData.event_type,
			visibility: formData.visibility,
			hasAdmissionQuestionnaire: hasAdmissionQuestionnaire([
				...questionnaires,
				...seriesQuestionnaires
			])
		}
	);
	const stopFix = $derived(unsaved ? saleBlock(unsaved) : null);
	const stops = $derived(!!savedAccess && !!unsaved && stopsSale(savedAccess, unsaved));
	const live = createQuery(() => ({
		...liveListingsQueryOptions(eventId ?? ''),
		enabled: stops && !!eventId
	}));

	// Admin setting warnings (#1314). Fix links only point at fields mounted in this mode:
	// the admission fields (invitation requests, full profile) exist in edit mode only.
	const settingWarnings = $derived.by(() => {
		const edit = mode === 'edit';
		const linked = edit
			? [...questionnaires, ...seriesQuestionnaires].map((q) => ({
					questionnaire_type: q.questionnaire_type,
					status: q.questionnaire?.status
				}))
			: undefined;
		const guest = { ...formData, questionnaires: linked };
		const b1 = invitationRequestsOffWarning(formData);
		const b2 = invitationRequestsIgnoredWarning(formData);
		const b4 = hiddenOpenEventWarning({ ...formData, status });
		const b3 =
			acceptMembershipRequests === undefined
				? null
				: membersOnlyEventUnreachable({
						event_type: formData.event_type,
						accept_membership_requests: acceptMembershipRequests,
						status,
						start: formData.start,
						end: formData.end,
						now: Date.now()
					});
		const b5a = guestFullProfileWarning(guest);
		const b5b = guestNeedsInvitationWarning(guest);
		const platforms = stops && !live.isError ? (live.data ?? []) : [];
		const stop = platforms.length > 0 ? saleStopsWarning(platforms.join(', ')) : null;
		return compactWarnings([
			stop &&
				(stopFix === 'event_hidden'
					? withFix(stop, 'access-visibility', fixVisibility)
					: stopFix === 'event_private'
						? withFix(stop, 'access-event-type', fixEventType)
						: stop),
			b1 && (edit ? withFix(b1, 'accept-invitation-requests', fixAllowRequests) : b1),
			b2 && withFix(b2, 'access-event-type', fixEventType),
			b3 &&
				(edit && organizationSlug
					? withLink(
							b3,
							`${resolve('/(auth)/org/[slug]/admin/settings', { slug: organizationSlug })}#accept_membership_requests`,
							() => m['adminWarnings.fixMembershipRequests']()
						)
					: b3),
			b4 && withFix(b4, 'access-visibility', fixVisibility),
			b5a && (edit ? withFix(b5a, 'requires-full-profile', fixFullProfile) : b5a),
			b5b && (edit ? withFix(b5b, 'can-attend-without-login', fixGuest) : b5b)
		]);
	});

	const visibilityOptions: RadioTileOption[] = $derived([
		{
			value: 'public',
			title: m['SFwESEssentialsStep.public'](),
			description: m['SFwESEssentialsStep.anyoneCanSee']()
		},
		{
			value: 'unlisted',
			title: m['SFwESEssentialsStep.unlisted'](),
			description: m['SFwESEssentialsStep.unlistedDescription']()
		},
		{
			value: 'private',
			title: m['SFwESEssentialsStep.private'](),
			description: m['SFwESEssentialsStep.onlyInvitedUsers']()
		},
		{
			value: 'members-only',
			title: m['SFwESEssentialsStep.membersOnly'](),
			description: m['SFwESEssentialsStep.membersOnlyDescription']()
		},
		{
			value: 'staff-only',
			title: m['SFwESEssentialsStep.staffOnly'](),
			description: m['SFwESEssentialsStep.staffOnlyDescription']()
		}
	]);

	const eventTypeOptions: RadioTileOption[] = $derived([
		{
			value: 'public',
			title: m['SFwESEssentialsStep.public'](),
			description: m['SFwESEssentialsStep.everyoneCanAttend']()
		},
		{
			value: 'private',
			title: m['SFwESEssentialsStep.private'](),
			description: m['SFwESEssentialsStep.onlyInvitedPeople']()
		},
		{
			value: 'members-only',
			title: m['SFwESEssentialsStep.membersOnly'](),
			description: m['SFwESEssentialsStep.onlyOrganizationMembers']()
		}
	]);
</script>

<EditorSection
	id="section-access"
	title={m['eventEditor.sectionAccess']()}
	subtitle={m['eventEditor.subtitleAccess']()}
>
	<!-- Visibility -->
	<div class="space-y-2">
		<p class="text-sm font-medium">
			<span class="flex items-center gap-2">
				<Eye class="h-4 w-4" aria-hidden="true" />
				{m['SFwESEssentialsStep.visibilityHeading']()}
			</span>
			<span class="mt-0.5 block text-xs font-normal text-muted-foreground">
				{m['SFwESEssentialsStep.visibilitySubLabel']()}
			</span>
		</p>
		<RadioTileGroup
			name="visibility"
			focusId="access-visibility"
			options={visibilityOptions}
			value={formData.visibility}
			ariaLabel={m['essentialsStep.eventVisibilityAriaLabel']()}
			onSelect={(value) =>
				onUpdate({ visibility: value as NonNullable<EditorFormData['visibility']> })}
		/>
	</div>

	<!-- Event type -->
	<div class="space-y-2">
		<p class="text-sm font-medium">
			<span class="flex items-center gap-2">
				<Users class="h-4 w-4" aria-hidden="true" />
				{m['SFwESEssentialsStep.eventTypeHeading']()}
			</span>
			<span class="mt-0.5 block text-xs font-normal text-muted-foreground">
				{m['SFwESEssentialsStep.eventTypeSubLabel']()}
			</span>
		</p>
		<p class="text-xs text-muted-foreground">{m['SFwESEssentialsStep.eventTypeExplanation']()}</p>
		<RadioTileGroup
			name="event_type"
			focusId="access-event-type"
			options={eventTypeOptions}
			value={formData.event_type}
			ariaLabel={m['essentialsStep.eventTypeAriaLabel']()}
			columnsClass="sm:grid-cols-3"
			onSelect={(value) =>
				onUpdate({ event_type: value as NonNullable<EditorFormData['event_type']> })}
		/>
	</div>

	<AccessExplanation visibility={formData.visibility} eventType={formData.event_type} />
	{#if organizationSlug}
		<AccessGuideLink {organizationSlug} topic="event" />
	{/if}

	<EditorSubGroup>
		<TicketingModeField
			requiresTicket={formData.requires_ticket ?? false}
			locked={ticketingLocked}
			onChange={(requiresTicket) => onUpdate({ requires_ticket: requiresTicket })}
		/>
	</EditorSubGroup>

	{#if mode === 'edit'}
		<EditorSubGroup title={m['detailsStep.admissionScreening']()}>
			<AdmissionScreeningSection
				bare
				{formData}
				{eventId}
				{organizationId}
				{organizationSlug}
				{accessToken}
				{questionnaires}
				{onUpdate}
				onAssignQuestionnaire={() => (isQuestionnaireModalOpen = true)}
			/>
		</EditorSubGroup>

		<EditorSubGroup title={m['eventEditor.subGuestAttendance']()}>
			<label
				class="flex cursor-pointer items-center gap-3 rounded-md border border-input p-3 transition-colors hover:bg-accent"
			>
				<input
					id="can-attend-without-login"
					type="checkbox"
					checked={formData.can_attend_without_login || false}
					onchange={(e) => onUpdate({ can_attend_without_login: e.currentTarget.checked })}
					class="h-4 w-4 rounded border-input text-primary focus:ring-2 focus:ring-ring"
				/>
				<div class="flex-1">
					<div class="font-medium">{m['detailsStep.canAttendWithoutLogin']()}</div>
					<div class="text-sm text-muted-foreground">
						{m['detailsStep.canAttendWithoutLoginHint']()}
					</div>
				</div>
			</label>
			<AcceptGuestQuestionnairesField {formData} {onUpdate} />

			{#if formData.can_attend_without_login}
				<div class="rounded-lg border border-destructive bg-destructive/10 p-4" role="alert">
					<div class="flex items-start gap-3">
						<AlertTriangle class="mt-0.5 h-5 w-5 shrink-0 text-destructive" aria-hidden="true" />
						<div class="flex-1 space-y-1">
							<p class="font-medium text-destructive">
								{m['detailsStep.guestAttendanceWarningTitle']()}
							</p>
							<p class="text-sm text-destructive/90">
								{m['detailsStep.guestAttendanceWarningBody']()}
							</p>
						</div>
					</div>
				</div>
			{/if}
		</EditorSubGroup>
	{/if}

	<AdminWarningList
		warnings={settingWarnings}
		entityId={eventId ?? undefined}
		baselineReady={questionnairesReady}
		fallbackFocusId="access-visibility"
	/>
</EditorSection>

<!-- Questionnaire Assignment Modal -->
{#if isQuestionnaireModalOpen && eventId && organizationId && organizationSlug && accessToken}
	<EventQuestionnaireAssignmentModal
		bind:open={isQuestionnaireModalOpen}
		{eventId}
		currentlyAssigned={questionnaires}
		saved={savedAccess}
		{organizationId}
		{organizationSlug}
		{accessToken}
		onClose={() => (isQuestionnaireModalOpen = false)}
	/>
{/if}
