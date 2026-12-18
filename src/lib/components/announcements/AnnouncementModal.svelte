<script lang="ts">
	import * as m from '$lib/paraglide/messages.js';
	import type {
		AnnouncementSchema,
		AnnouncementScheduleSchema,
		MembershipTierSchema
	} from '$lib/api/generated/types.gen';
	import {
		organizationadminannouncementsCreateAnnouncement,
		organizationadminannouncementsUpdateAnnouncement,
		organizationadminannouncementsSendAnnouncement,
		organizationadminannouncementsScheduleAnnouncement
	} from '$lib/api/generated/sdk.gen';
	import { Dialog, DialogContent, DialogHeader, DialogTitle } from '$lib/components/ui/dialog';
	import { Button } from '$lib/components/ui/button';
	import { Label } from '$lib/components/ui/label';
	import { Input } from '$lib/components/ui/input';
	import { Checkbox } from '$lib/components/ui/checkbox';
	import MarkdownEditor from '$lib/components/forms/MarkdownEditor.svelte';
	import AnnouncementScheduleFields from './AnnouncementScheduleFields.svelte';
	import EventCombobox from './EventCombobox.svelte';
	import type {
		SendMode,
		ScheduleKind,
		ScheduleAnchor,
		OffsetDirection
	} from './AnnouncementScheduleFields.svelte';
	import {
		Loader2,
		ChevronDown,
		ChevronUp,
		Users,
		UserCog,
		Calendar,
		Layers
	} from '@lucide/svelte';
	import { createMutation, useQueryClient } from '@tanstack/svelte-query';
	import { authStore } from '$lib/stores/auth.svelte';
	import { toast } from 'svelte-sonner';
	import { cn } from '$lib/utils/cn';

	type TargetType = 'all_members' | 'staff_only' | 'event' | 'tiers';

	interface Props {
		announcement: AnnouncementSchema | null;
		open: boolean;
		organizationSlug: string;
		preSelectedEventId?: string;
		/**
		 * Name of `preSelectedEventId`. The picker searches a paginated endpoint and
		 * can therefore never assume the pre-selected event is among the rows it
		 * happens to be showing, so the label has to come from the caller.
		 */
		preSelectedEventName?: string;
		tiers?: MembershipTierSchema[];
		onClose: () => void;
		onSuccess: () => void;
	}

	const {
		announcement,
		open,
		organizationSlug,
		preSelectedEventId,
		preSelectedEventName,
		tiers = [],
		onClose,
		onSuccess
	}: Props = $props();

	const queryClient = useQueryClient();

	// Form state
	let title = $state('');
	let body = $state('');
	let targetType = $state<TargetType>('all_members');
	let selectedEventId = $state<string | null>(null);
	/** Kept alongside the id so the picker can label a selection it hasn't fetched. */
	let selectedEventName = $state<string | null>(null);
	let includePastEvents = $state(false);
	let selectedTierIds = $state<string[]>([]);
	let pastVisibility = $state(true);
	let resendToNewSignups = $state(false);
	let showAdvanced = $state(false);
	let errors = $state<{ title?: string; body?: string; target?: string; schedule?: string }>({});

	// Scheduling (#454)
	let sendMode = $state<SendMode>('now');
	let scheduleKind = $state<ScheduleKind>('absolute');
	let scheduledAt = $state('');
	let scheduleAnchor = $state<ScheduleAnchor>('event_start');
	let offsetDirection = $state<OffsetDirection>('before');
	let offsetMinutes = $state<number | null>(null);

	// Derived
	const isEditing = $derived(!!announcement);
	const accessToken = $derived(authStore.accessToken);

	// Sync form with announcement prop (for editing)
	$effect(() => {
		if (open) {
			includePastEvents = false;
			if (announcement) {
				title = announcement.title;
				body = announcement.body ?? '';
				pastVisibility = announcement.past_visibility ?? true;
				resendToNewSignups = announcement.resend_to_new_signups ?? false;

				// Load existing schedule (#454) so editing a scheduled announcement
				// reopens in the same mode.
				if (announcement.status === 'scheduled') {
					sendMode = 'schedule';
					if (announcement.schedule_anchor) {
						scheduleKind = 'relative';
						scheduleAnchor = announcement.schedule_anchor;
						const off = announcement.schedule_offset_minutes ?? 0;
						offsetDirection = off < 0 ? 'before' : 'after';
						offsetMinutes = Math.abs(off) || null;
						scheduledAt = '';
					} else {
						scheduleKind = 'absolute';
						scheduledAt = announcement.scheduled_at ?? '';
						offsetMinutes = null;
					}
				} else {
					sendMode = 'now';
					scheduleKind = 'absolute';
					scheduledAt = '';
					scheduleAnchor = 'event_start';
					offsetDirection = 'before';
					offsetMinutes = null;
				}

				// Determine target type from announcement
				selectedEventId = null;
				selectedEventName = null;
				if (announcement.event_id) {
					targetType = 'event';
					selectedEventId = announcement.event_id;
					selectedEventName = announcement.event_name ?? null;
				} else if (announcement.target_staff_only) {
					targetType = 'staff_only';
				} else if (announcement.target_tiers && announcement.target_tiers.length > 0) {
					targetType = 'tiers';
					selectedTierIds = announcement.target_tiers.map((t) => t.id);
					showAdvanced = true;
				} else {
					targetType = 'all_members';
				}
			} else {
				// Reset for create mode
				title = '';
				body = '';
				targetType = preSelectedEventId ? 'event' : 'all_members';
				selectedEventId = preSelectedEventId || null;
				selectedEventName = preSelectedEventId ? (preSelectedEventName ?? null) : null;
				selectedTierIds = [];
				pastVisibility = true;
				resendToNewSignups = false;
				showAdvanced = false;
				sendMode = 'now';
				scheduleKind = 'absolute';
				scheduledAt = '';
				scheduleAnchor = 'event_start';
				offsetDirection = 'before';
				offsetMinutes = null;
			}
			errors = {};
		}
	});

	// Create mutation
	const createMut = createMutation(() => ({
		mutationFn: async (data: {
			title: string;
			body: string;
			event_id?: string | null;
			target_all_members?: boolean;
			target_tier_ids?: string[];
			target_staff_only?: boolean;
			past_visibility?: boolean;
		}) => {
			const response = await organizationadminannouncementsCreateAnnouncement({
				path: { slug: organizationSlug },
				body: data,
				headers: { Authorization: `Bearer ${accessToken}` }
			});
			if (response.error) throw response.error;
			return response.data;
		},
		onSuccess: () => {
			toast.success(m['announcements.toast.created']());
			queryClient.invalidateQueries({ queryKey: ['announcements', organizationSlug] });
			onSuccess();
		},
		onError: () => {
			toast.error(m['announcements.toast.error']());
		}
	}));

	// Update mutation
	const updateMut = createMutation(() => ({
		mutationFn: async (data: {
			title?: string | null;
			body?: string | null;
			event_id?: string | null;
			target_all_members?: boolean | null;
			target_tier_ids?: string[] | null;
			target_staff_only?: boolean | null;
			past_visibility?: boolean | null;
		}) => {
			if (!announcement?.id) throw new Error('No announcement ID');
			const response = await organizationadminannouncementsUpdateAnnouncement({
				path: { slug: organizationSlug, announcement_id: announcement.id },
				body: data,
				headers: { Authorization: `Bearer ${accessToken}` }
			});
			if (response.error) throw response.error;
			return response.data;
		},
		onSuccess: () => {
			toast.success(m['announcements.toast.updated']());
			queryClient.invalidateQueries({ queryKey: ['announcements', organizationSlug] });
			onSuccess();
		},
		onError: () => {
			toast.error(m['announcements.toast.error']());
		}
	}));

	// Send mutation
	const sendMut = createMutation(() => ({
		mutationFn: async (announcementId: string) => {
			const response = await organizationadminannouncementsSendAnnouncement({
				path: { slug: organizationSlug, announcement_id: announcementId },
				headers: { Authorization: `Bearer ${accessToken}` }
			});
			if (response.error) throw response.error;
			return response.data;
		},
		onSuccess: () => {
			toast.success(m['announcements.toast.sent']());
			queryClient.invalidateQueries({ queryKey: ['announcements', organizationSlug] });
			onSuccess();
		},
		onError: () => {
			toast.error(m['announcements.toast.error']());
		}
	}));

	// Schedule mutation (#454) — runs after create/update, mirroring send.
	const scheduleMut = createMutation(() => ({
		mutationFn: async (vars: { announcementId: string; payload: AnnouncementScheduleSchema }) => {
			const response = await organizationadminannouncementsScheduleAnnouncement({
				path: { slug: organizationSlug, announcement_id: vars.announcementId },
				body: vars.payload,
				headers: { Authorization: `Bearer ${accessToken}` }
			});
			if (response.error) throw response.error;
			return response.data;
		},
		onSuccess: () => {
			toast.success(m['announcements.toast.scheduled']());
			queryClient.invalidateQueries({ queryKey: ['announcements', organizationSlug] });
			onSuccess();
		},
		onError: () => {
			toast.error(m['announcements.toast.error']());
		}
	}));

	const isSaving = $derived(createMut.isPending || updateMut.isPending);
	const isSending = $derived(sendMut.isPending);
	const isScheduling = $derived(scheduleMut.isPending);
	const isBusy = $derived(isSaving || isSending || isScheduling);

	const isEventTarget = $derived(targetType === 'event');

	// Validation
	function validate(): boolean {
		errors = {};

		if (!title.trim()) {
			errors.title = m['announcements.validation.titleRequired']();
			return false;
		}

		if (!body.trim()) {
			errors.body = m['announcements.validation.bodyRequired']();
			return false;
		}

		if (targetType === 'event' && !selectedEventId) {
			errors.target = m['announcements.validation.eventRequired']();
			return false;
		}

		if (targetType === 'tiers' && selectedTierIds.length === 0) {
			errors.target = m['announcements.validation.tiersRequired']();
			return false;
		}

		// Validate schedule when scheduling (#454).
		if (sendMode === 'schedule') {
			if (scheduleKind === 'absolute') {
				if (!scheduledAt) {
					errors.schedule = m['announcements.validation.scheduledAtRequired']();
					return false;
				}
				if (new Date(scheduledAt).getTime() <= Date.now()) {
					errors.schedule = m['announcements.validation.scheduledAtFuture']();
					return false;
				}
			} else if (!offsetMinutes || offsetMinutes < 1) {
				errors.schedule = m['announcements.validation.offsetRequired']();
				return false;
			}
		}

		return true;
	}

	function getFormData() {
		return {
			title: title.trim(),
			body: body.trim(),
			event_id: targetType === 'event' ? selectedEventId : null,
			target_all_members: targetType === 'all_members',
			target_tier_ids: targetType === 'tiers' ? selectedTierIds : [],
			target_staff_only: targetType === 'staff_only',
			past_visibility: pastVisibility,
			// Backend rejects resend_to_new_signups unless the announcement targets
			// an event, so never send it for member/staff/tier targets.
			resend_to_new_signups: isEventTarget ? resendToNewSignups : false
		};
	}

	function getSchedulePayload(): AnnouncementScheduleSchema {
		if (scheduleKind === 'absolute') {
			return {
				scheduled_at: new Date(scheduledAt).toISOString(),
				schedule_anchor: null,
				schedule_offset_minutes: null
			};
		}
		const magnitude = offsetMinutes ?? 0;
		return {
			scheduled_at: null,
			schedule_anchor: scheduleAnchor,
			schedule_offset_minutes: offsetDirection === 'before' ? -magnitude : magnitude
		};
	}

	function handleSaveDraft() {
		if (!validate()) return;

		const data = getFormData();

		if (isEditing) {
			updateMut.mutate(data);
		} else {
			createMut.mutate(data);
		}
	}

	async function handlePrimaryAction() {
		if (!validate()) return;

		const data = getFormData();

		// After the draft is persisted, either send immediately or schedule it.
		const finalize = (id?: string | null) => {
			if (!id) return;
			if (sendMode === 'schedule') {
				scheduleMut.mutate({ announcementId: id, payload: getSchedulePayload() });
			} else {
				sendMut.mutate(id);
			}
		};

		if (isEditing) {
			updateMut.mutate(data, { onSuccess: (updated) => finalize(updated?.id) });
		} else {
			createMut.mutate(data, { onSuccess: (created) => finalize(created?.id) });
		}
	}

	function handleSubmit() {
		// Default form submit saves as draft
		handleSaveDraft();
	}

	function handleTargetChange(newTarget: TargetType) {
		targetType = newTarget;
		errors.target = undefined;
	}

	function toggleTier(tierId: string) {
		if (selectedTierIds.includes(tierId)) {
			selectedTierIds = selectedTierIds.filter((id) => id !== tierId);
		} else {
			selectedTierIds = [...selectedTierIds, tierId];
		}
	}

	// Target options
	const targetOptions: Array<{
		value: TargetType;
		label: string;
		description: string;
		icon: typeof Users;
		advanced?: boolean;
	}> = [
		{
			value: 'all_members',
			label: m['announcements.form.target.allMembers'](),
			description: m['announcements.form.target.allMembersDesc'](),
			icon: Users
		},
		{
			value: 'staff_only',
			label: m['announcements.form.target.staffOnly'](),
			description: m['announcements.form.target.staffOnlyDesc'](),
			icon: UserCog
		},
		{
			value: 'event',
			label: m['announcements.form.target.eventAttendees'](),
			description: m['announcements.form.target.eventAttendeesDesc'](),
			icon: Calendar
		},
		{
			value: 'tiers',
			label: m['announcements.form.target.specificTiers'](),
			description: m['announcements.form.target.specificTiersDesc'](),
			icon: Layers,
			advanced: true
		}
	];

	// Filter options based on advanced toggle
	const visibleOptions = $derived(
		showAdvanced ? targetOptions : targetOptions.filter((o) => !o.advanced)
	);
</script>

<Dialog
	{open}
	onOpenChange={(isOpen) => {
		if (!isOpen) onClose();
	}}
>
	<DialogContent
		class="max-h-[90dvh] max-w-2xl overflow-y-auto overflow-x-hidden [grid-template-columns:minmax(0,1fr)]"
	>
		<DialogHeader>
			<DialogTitle>
				{isEditing ? m['announcements.edit']() : m['announcements.new']()}
			</DialogTitle>
		</DialogHeader>

		<form
			onsubmit={(e) => {
				e.preventDefault();
				handleSubmit();
			}}
			class="min-w-0 space-y-6 py-4"
		>
			<!-- Title -->
			<div class="space-y-2">
				<Label for="announcement-title">
					{m['announcements.form.title']()}
					<span class="text-destructive">*</span>
				</Label>
				<Input
					id="announcement-title"
					type="text"
					bind:value={title}
					placeholder={m['announcements.form.titlePlaceholder']()}
					disabled={isSaving}
					maxlength={150}
					aria-invalid={!!errors.title}
					aria-describedby={errors.title ? 'title-error' : undefined}
					class={errors.title ? 'border-destructive' : ''}
				/>
				{#if errors.title}
					<p id="title-error" class="text-sm text-destructive">
						{errors.title}
					</p>
				{/if}
			</div>

			<!-- Body -->
			<div class="space-y-2">
				<MarkdownEditor
					bind:value={body}
					label={m['announcements.form.body']()}
					placeholder={m['announcements.form.bodyPlaceholder']()}
					rows={8}
					disabled={isSaving}
					required
					error={errors.body}
				/>
			</div>

			<!-- Target Selection -->
			<div class="space-y-3">
				<Label>{m['announcements.form.target']()} <span class="text-destructive">*</span></Label>

				<div class="grid gap-2">
					{#each visibleOptions as option (option.value)}
						<button
							type="button"
							onclick={() => handleTargetChange(option.value)}
							class={cn(
								'flex items-start gap-3 rounded-lg border p-3 text-left transition-colors',
								targetType === option.value
									? 'border-primary bg-primary/5'
									: 'border-border hover:border-primary/50'
							)}
							disabled={isSaving}
						>
							<div
								class={cn(
									'flex h-8 w-8 shrink-0 items-center justify-center rounded-md',
									targetType === option.value ? 'bg-primary text-primary-foreground' : 'bg-muted'
								)}
							>
								<option.icon class="h-4 w-4" />
							</div>
							<div class="min-w-0 flex-1 break-words">
								<div class="font-medium">{option.label}</div>
								<div class="text-sm text-muted-foreground">{option.description}</div>
							</div>
						</button>
					{/each}
				</div>

				<!-- Advanced targeting toggle -->
				{#if !showAdvanced && tiers.length > 0}
					<button
						type="button"
						onclick={() => (showAdvanced = true)}
						class="flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
					>
						<ChevronDown class="h-4 w-4" />
						{m['announcements.form.advancedTargeting']()}
					</button>
				{:else if showAdvanced}
					<button
						type="button"
						onclick={() => {
							showAdvanced = false;
							if (targetType === 'tiers') {
								targetType = 'all_members';
							}
						}}
						class="flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
					>
						<ChevronUp class="h-4 w-4" />
						{m['announcements.form.advancedTargeting']()}
					</button>
				{/if}

				<!-- Event selector -->
				{#if targetType === 'event'}
					<div class="space-y-2 sm:ml-11">
						<Label for="event-select">{m['announcements.form.selectEvent']()}</Label>
						<!--
							A plain <select> capped at one page of events made every event past
							the cap unselectable in a large org (#815) — this is a typeahead
							over the same paginated endpoint instead.
						-->
						<EventCombobox
							id="event-select"
							{organizationSlug}
							value={selectedEventId}
							valueLabel={selectedEventName}
							includePast={includePastEvents}
							disabled={isSaving}
							invalid={!!errors.target}
							describedBy={errors.target ? 'announcement-target-error' : undefined}
							onSelect={(choice) => {
								selectedEventId = choice?.id ?? null;
								selectedEventName = choice?.name ?? null;
								errors.target = undefined;
							}}
						/>
						<!-- Include past events checkbox -->
						<div class="flex items-center gap-2">
							<Checkbox
								id="include-past-events"
								checked={includePastEvents}
								onCheckedChange={(checked) => {
									includePastEvents = checked === true;
								}}
								disabled={isSaving}
							/>
							<Label for="include-past-events" class="cursor-pointer text-sm font-normal">
								{m['announcements.form.includePastEvents']()}
							</Label>
						</div>
					</div>
				{/if}

				<!-- Tier selector -->
				{#if targetType === 'tiers'}
					<div class="space-y-2 sm:ml-11">
						<Label>{m['announcements.form.selectTiers']()}</Label>
						<div class="space-y-2 rounded-md border p-3">
							{#each tiers.filter( (t): t is MembershipTierSchema & { id: string } => Boolean(t.id) ) as tier (tier.id)}
								<div class="flex items-center gap-2">
									<Checkbox
										id="tier-{tier.id}"
										checked={selectedTierIds.includes(tier.id)}
										onCheckedChange={() => toggleTier(tier.id)}
										disabled={isSaving}
									/>
									<Label for="tier-{tier.id}" class="cursor-pointer font-normal">
										{tier.name}
									</Label>
								</div>
							{:else}
								<p class="text-sm text-muted-foreground">
									{m['announcements.form.selectTiersPlaceholder']()}
								</p>
							{/each}
						</div>
					</div>
				{/if}

				{#if errors.target}
					<!-- id is referenced by the event picker's aria-describedby so an
					     invalid field announces WHY, not just "invalid". -->
					<p id="announcement-target-error" class="text-sm text-destructive">{errors.target}</p>
				{/if}
			</div>

			<!-- Past Visibility (page visibility for late joiners) -->
			<div class="flex items-start gap-3 rounded-lg border p-3">
				<Checkbox
					id="past-visibility"
					bind:checked={pastVisibility}
					disabled={isBusy}
					class="mt-0.5"
				/>
				<div class="min-w-0 flex-1 break-words">
					<Label for="past-visibility" class="cursor-pointer font-medium">
						{m['announcements.form.pastVisibility']()}
					</Label>
					<p class="text-sm text-muted-foreground">
						{m['announcements.form.pastVisibilityDesc']()}
					</p>
				</div>
			</div>

			<!-- Email late joiners (delta send, #455) — event announcements only -->
			{#if isEventTarget}
				<div class="flex items-start gap-3 rounded-lg border p-3">
					<Checkbox
						id="resend-new-signups"
						bind:checked={resendToNewSignups}
						disabled={isBusy}
						class="mt-0.5"
					/>
					<div class="min-w-0 flex-1 break-words">
						<Label for="resend-new-signups" class="cursor-pointer font-medium">
							{m['announcements.form.resendToNewSignups']()}
						</Label>
						<p class="text-sm text-muted-foreground">
							{m['announcements.form.resendToNewSignupsDesc']()}
						</p>
					</div>
				</div>
			{/if}

			<!-- Schedule (#454) -->
			<AnnouncementScheduleFields
				bind:sendMode
				bind:scheduleKind
				bind:scheduledAt
				bind:scheduleAnchor
				bind:offsetDirection
				bind:offsetMinutes
				{isEventTarget}
				disabled={isBusy}
				error={errors.schedule}
			/>

			<!-- Actions -->
			<div class="flex flex-col-reverse gap-2 pt-4 sm:flex-row sm:justify-end">
				<Button type="button" variant="outline" onclick={onClose} disabled={isBusy}>
					{m['announcements.cancel']()}
				</Button>
				<Button type="submit" variant="secondary" disabled={isBusy}>
					{#if isSaving}
						<Loader2 class="mr-2 h-4 w-4 animate-spin" />
					{/if}
					{isEditing ? m['announcements.updateDraft']() : m['announcements.saveDraft']()}
				</Button>
				<Button type="button" onclick={handlePrimaryAction} disabled={isBusy}>
					{#if isSending || isScheduling}
						<Loader2 class="mr-2 h-4 w-4 animate-spin" />
					{/if}
					{sendMode === 'schedule'
						? m['announcements.scheduleAction']()
						: m['announcements.send']()}
				</Button>
			</div>
		</form>
	</DialogContent>
</Dialog>
