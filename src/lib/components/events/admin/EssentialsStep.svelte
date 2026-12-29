<script lang="ts">
	import * as m from '$lib/paraglide/messages.js';
	import type { EventCreateSchema } from '$lib/api/generated/types.gen';
	import { cn } from '$lib/utils/cn';
	import { formatDateTimeReadback } from '$lib/utils/date';
	import { Calendar, Eye, Users, Ticket } from '@lucide/svelte';
	import AccessGuideLink from '$lib/components/guides/AccessGuideLink.svelte';
	import AccessExplanation from './editor/sections/AccessExplanation.svelte';

	interface Props {
		formData: Partial<EventCreateSchema> & { requires_ticket?: boolean; venue_id?: string | null };
		validationErrors: Record<string, string>;
		organizationSlug: string;
		onUpdate: (
			data: Partial<EventCreateSchema> & { requires_ticket?: boolean; venue_id?: string | null }
		) => void;
	}

	const { formData, validationErrors, organizationSlug, onUpdate }: Props = $props();

	// Unambiguous textual readbacks for the native datetime inputs; '' when the
	// value is empty or unparseable, so the hint is gated on the rendered text.
	const startReadback = $derived(formatDateTimeReadback(formData.start));
	const endReadback = $derived(formatDateTimeReadback(formData.end));
</script>

<div class="space-y-6">
	<!-- Event Name -->
	<div class="space-y-2">
		<label for="event-name" class="block text-sm font-medium">
			{m['essentialsStep.eventNameLabel']()} <span class="text-destructive">*</span>
		</label>
		<input
			id="event-name"
			type="text"
			value={formData.name || ''}
			oninput={(e) => onUpdate({ name: e.currentTarget.value })}
			placeholder={m['essentialsStep.eventNamePlaceholder']()}
			required
			aria-invalid={!!validationErrors.name}
			aria-describedby={validationErrors.name ? 'event-name-error' : undefined}
			class={cn(
				'flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm transition-colors placeholder:text-muted-foreground focus:border-ring focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50',
				validationErrors.name && 'border-destructive'
			)}
		/>
		{#if validationErrors.name}
			<p id="event-name-error" class="text-sm text-destructive" role="alert">
				{validationErrors.name}
			</p>
		{/if}
		<p class="text-xs text-muted-foreground">{m['SFwESEssentialsStep.clearDescriptiveName']()}</p>
	</div>

	<!-- Start Date/Time -->
	<div class="space-y-2">
		<label for="event-start" class="block text-sm font-medium">
			<span class="flex items-center gap-2">
				<Calendar class="h-4 w-4" aria-hidden="true" />
				{m['essentialsStep.startDateTime']()} <span class="text-destructive">*</span>
			</span>
		</label>
		<input
			id="event-start"
			type="datetime-local"
			value={formData.start || ''}
			oninput={(e) => onUpdate({ start: e.currentTarget.value })}
			required
			aria-invalid={!!validationErrors.start}
			aria-describedby={validationErrors.start ? 'event-start-error' : undefined}
			class={cn(
				'flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm transition-colors focus:border-ring focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50',
				validationErrors.start && 'border-destructive'
			)}
		/>
		{#if validationErrors.start}
			<p id="event-start-error" class="text-sm text-destructive" role="alert">
				{validationErrors.start}
			</p>
		{/if}
		{#if startReadback}
			<p class="text-xs text-muted-foreground">
				{m['dateTimePicker.selectedDate']({ value: startReadback })}
			</p>
		{/if}
		<p class="text-xs text-muted-foreground">
			{m['essentialsStep.localTimezoneHint']({
				timezone: Intl.DateTimeFormat().resolvedOptions().timeZone
			})}
		</p>
	</div>

	<!-- Open-ended toggle -->
	<div class="space-y-2">
		<label class="flex items-center gap-2 text-sm font-medium">
			<input
				type="checkbox"
				checked={formData.is_open_ended ?? false}
				onchange={(e) => onUpdate({ is_open_ended: e.currentTarget.checked })}
				class="h-4 w-4 rounded border-input"
			/>
			{m['essentialsStep.openEndedToggle']()}
		</label>
		<p class="text-xs text-muted-foreground">{m['essentialsStep.openEndedHelp']()}</p>
	</div>

	<!-- End Date/Time (hidden when open-ended) -->
	{#if !formData.is_open_ended}
		<div class="space-y-2">
			<label for="event-end" class="block text-sm font-medium">
				<span class="flex items-center gap-2">
					<Calendar class="h-4 w-4" aria-hidden="true" />
					{m['essentialsStep.endDateTime']()} <span class="text-destructive">*</span>
				</span>
			</label>
			<input
				id="event-end"
				type="datetime-local"
				value={formData.end || ''}
				oninput={(e) => onUpdate({ end: e.currentTarget.value })}
				required
				aria-invalid={!!validationErrors.end}
				aria-describedby={validationErrors.end ? 'event-end-error' : undefined}
				class={cn(
					'flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm transition-colors focus:border-ring focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50',
					validationErrors.end && 'border-destructive'
				)}
			/>
			{#if validationErrors.end}
				<p id="event-end-error" class="text-sm text-destructive" role="alert">
					{validationErrors.end}
				</p>
			{/if}
			{#if endReadback}
				<p class="text-xs text-muted-foreground">
					{m['dateTimePicker.selectedDate']({ value: endReadback })}
				</p>
			{/if}
		</div>
	{/if}

	<!-- Visibility -->
	<div class="space-y-2">
		<label class="block text-sm font-medium">
			<span class="flex items-center gap-2">
				<Eye class="h-4 w-4" aria-hidden="true" />
				{m['SFwESEssentialsStep.visibilityHeading']()}
			</span>
			<span class="mt-0.5 block text-xs font-normal text-muted-foreground">
				{m['SFwESEssentialsStep.visibilitySubLabel']()}
			</span>
		</label>
		<div
			class="space-y-2"
			role="radiogroup"
			aria-label={m['essentialsStep.eventVisibilityAriaLabel']()}
		>
			<label
				class="group flex cursor-pointer items-center gap-3 rounded-md border border-input p-3 transition-colors hover:bg-accent"
			>
				<input
					type="radio"
					name="visibility"
					value="public"
					checked={formData.visibility === 'public'}
					onchange={(e) => onUpdate({ visibility: e.currentTarget.value as 'public' })}
					class="h-4 w-4 border-input text-primary focus:ring-2 focus:ring-ring"
				/>
				<div class="flex-1">
					<div class="font-medium group-hover:text-accent-foreground">
						{m['SFwESEssentialsStep.public']()}
					</div>
					<div class="text-sm text-muted-foreground group-hover:text-accent-foreground/80">
						{m['SFwESEssentialsStep.anyoneCanSee']()}
					</div>
				</div>
			</label>

			<label
				class="group flex cursor-pointer items-center gap-3 rounded-md border border-input p-3 transition-colors hover:bg-accent"
			>
				<input
					type="radio"
					name="visibility"
					value="unlisted"
					checked={formData.visibility === 'unlisted'}
					onchange={(e) => onUpdate({ visibility: e.currentTarget.value as 'unlisted' })}
					class="h-4 w-4 border-input text-primary focus:ring-2 focus:ring-ring"
				/>
				<div class="flex-1">
					<div class="font-medium group-hover:text-accent-foreground">
						{m['SFwESEssentialsStep.unlisted']()}
					</div>
					<div class="text-sm text-muted-foreground group-hover:text-accent-foreground/80">
						{m['SFwESEssentialsStep.unlistedDescription']()}
					</div>
				</div>
			</label>

			<label
				class="group flex cursor-pointer items-center gap-3 rounded-md border border-input p-3 transition-colors hover:bg-accent"
			>
				<input
					type="radio"
					name="visibility"
					value="private"
					checked={formData.visibility === 'private'}
					onchange={(e) => onUpdate({ visibility: e.currentTarget.value as 'private' })}
					class="h-4 w-4 border-input text-primary focus:ring-2 focus:ring-ring"
				/>
				<div class="flex-1">
					<div class="font-medium group-hover:text-accent-foreground">
						{m['SFwESEssentialsStep.private']()}
					</div>
					<div class="text-sm text-muted-foreground group-hover:text-accent-foreground/80">
						{m['SFwESEssentialsStep.onlyInvitedUsers']()}
					</div>
				</div>
			</label>

			<label
				class="group flex cursor-pointer items-center gap-3 rounded-md border border-input p-3 transition-colors hover:bg-accent"
			>
				<input
					type="radio"
					name="visibility"
					value="members-only"
					checked={formData.visibility === 'members-only'}
					onchange={(e) => onUpdate({ visibility: e.currentTarget.value as 'members-only' })}
					class="h-4 w-4 border-input text-primary focus:ring-2 focus:ring-ring"
				/>
				<div class="flex-1">
					<div class="font-medium group-hover:text-accent-foreground">
						{m['SFwESEssentialsStep.membersOnly']()}
					</div>
					<div class="text-sm text-muted-foreground group-hover:text-accent-foreground/80">
						{m['SFwESEssentialsStep.membersOnlyDescription']()}
					</div>
				</div>
			</label>

			<label
				class="group flex cursor-pointer items-center gap-3 rounded-md border border-input p-3 transition-colors hover:bg-accent"
			>
				<input
					type="radio"
					name="visibility"
					value="staff-only"
					checked={formData.visibility === 'staff-only'}
					onchange={(e) => onUpdate({ visibility: e.currentTarget.value as 'staff-only' })}
					class="h-4 w-4 border-input text-primary focus:ring-2 focus:ring-ring"
				/>
				<div class="flex-1">
					<div class="font-medium group-hover:text-accent-foreground">
						{m['SFwESEssentialsStep.staffOnly']()}
					</div>
					<div class="text-sm text-muted-foreground group-hover:text-accent-foreground/80">
						{m['SFwESEssentialsStep.staffOnlyDescription']()}
					</div>
				</div>
			</label>
		</div>
	</div>

	<!-- Event Type -->
	<div class="space-y-2">
		<label class="block text-sm font-medium">
			<span class="flex items-center gap-2">
				<Users class="h-4 w-4" aria-hidden="true" />
				{m['SFwESEssentialsStep.eventTypeHeading']()}
			</span>
			<span class="mt-0.5 block text-xs font-normal text-muted-foreground">
				{m['SFwESEssentialsStep.eventTypeSubLabel']()}
			</span>
		</label>

		<!-- Help text explaining Visibility vs Event Type -->
		<div class="rounded-md bg-muted p-3 text-sm">
			<p class="font-medium text-foreground">{m['SFwESEssentialsStep.whatsTheDifference']()}</p>
			<ul class="mt-2 space-y-1.5 text-xs text-muted-foreground">
				<li class="flex gap-2">
					<span class="text-primary">•</span>
					<span>
						<strong>{m['SFwESEssentialsStep.visibilityHeading']()}:</strong>
						{m['SFwESEssentialsStep.visibilityExplanation']()}
					</span>
				</li>
				<li class="flex gap-2">
					<span class="text-primary">•</span>
					<span>
						<strong>{m['SFwESEssentialsStep.eventTypeHeading']()}:</strong>
						{m['SFwESEssentialsStep.eventTypeExplanation']()}
					</span>
				</li>
			</ul>
		</div>

		<div class="space-y-2" role="radiogroup" aria-label={m['essentialsStep.eventTypeAriaLabel']()}>
			<label
				class="group flex cursor-pointer items-center gap-3 rounded-md border border-input p-3 transition-colors hover:bg-accent"
			>
				<input
					type="radio"
					name="event_type"
					value="public"
					checked={formData.event_type === 'public'}
					onchange={() => onUpdate({ event_type: 'public' })}
					class="h-4 w-4 border-input text-primary focus:ring-2 focus:ring-ring"
				/>
				<div class="flex-1">
					<div class="font-medium group-hover:text-accent-foreground">
						{m['SFwESEssentialsStep.public']()}
					</div>
					<div class="text-sm text-muted-foreground group-hover:text-accent-foreground/80">
						{m['SFwESEssentialsStep.everyoneCanAttend']()}
					</div>
				</div>
			</label>

			<label
				class="group flex cursor-pointer items-center gap-3 rounded-md border border-input p-3 transition-colors hover:bg-accent"
			>
				<input
					id="event-type-private"
					type="radio"
					name="event_type"
					value="private"
					checked={formData.event_type === 'private'}
					onchange={() => onUpdate({ event_type: 'private' })}
					class="h-4 w-4 border-input text-primary focus:ring-2 focus:ring-ring"
				/>
				<div class="flex-1">
					<div class="font-medium group-hover:text-accent-foreground">
						{m['SFwESEssentialsStep.private']()}
					</div>
					<div class="text-sm text-muted-foreground group-hover:text-accent-foreground/80">
						{m['SFwESEssentialsStep.onlyInvitedPeople']()}
					</div>
				</div>
			</label>

			<label
				class="group flex cursor-pointer items-center gap-3 rounded-md border border-input p-3 transition-colors hover:bg-accent"
			>
				<input
					type="radio"
					name="event_type"
					value="members-only"
					checked={formData.event_type === 'members-only'}
					onchange={() => onUpdate({ event_type: 'members-only' })}
					class="h-4 w-4 border-input text-primary focus:ring-2 focus:ring-ring"
				/>
				<div class="flex-1">
					<div class="font-medium group-hover:text-accent-foreground">
						{m['SFwESEssentialsStep.membersOnly']()}
					</div>
					<div class="text-sm text-muted-foreground group-hover:text-accent-foreground/80">
						{m['SFwESEssentialsStep.onlyOrganizationMembers']()}
					</div>
				</div>
			</label>
		</div>

		<!-- Dynamic explanation based on selected combination -->
		<AccessExplanation visibility={formData.visibility} eventType={formData.event_type} />
		<AccessGuideLink {organizationSlug} topic="event" />
	</div>

	<!-- Requires Ticket -->
	<div class="space-y-3">
		<div class="space-y-2">
			<label class="block text-sm font-medium">
				<span class="flex items-center gap-2">
					<Ticket class="h-4 w-4" aria-hidden="true" />
					{m['essentialsStep.ticketing']()}
				</span>
			</label>

			<!-- Immutability warning -->
			<div
				class="rounded-md border border-highlight bg-highlight/10 px-3 py-2.5 text-sm"
				role="alert"
			>
				<div class="flex items-start gap-2">
					<span class="text-highlight-foreground dark:text-highlight" aria-hidden="true">⚠️</span>
					<div class="flex-1 text-foreground">
						<p class="font-medium">{m['essentialsStep.ticketingImmutableWarning']()}</p>
						<p class="mt-1 text-xs text-muted-foreground">
							{m['essentialsStep.ticketingImmutableHint']()}
						</p>
					</div>
				</div>
			</div>

			<!-- Checkbox -->
			<label
				class="flex cursor-pointer items-center gap-3 rounded-md border border-input p-3 transition-colors hover:bg-accent"
			>
				<input
					type="checkbox"
					checked={formData.requires_ticket || false}
					onchange={(e) => onUpdate({ requires_ticket: e.currentTarget.checked })}
					class="h-4 w-4 rounded border-input text-primary focus:ring-2 focus:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
				/>
				<div class="flex-1">
					<div class="font-medium">{m['essentialsStep.requiresTicket']()}</div>
					<div class="text-sm text-muted-foreground">
						{m['essentialsStep.requiresTicketDescription']()}
					</div>
				</div>
			</label>
		</div>

		<!-- Help text explaining the difference -->
		<div class="rounded-md bg-muted p-3 text-sm">
			<p class="font-medium text-foreground">{m['essentialsStep.whatsTheDifference']()}</p>
			<ul class="mt-2 space-y-1.5 text-xs text-muted-foreground">
				<li class="flex gap-2">
					<span class="text-primary">•</span>
					<span>
						<strong>{m['essentialsStep.withTicketsLabel']()}</strong>
						{m['essentialsStep.withTicketsDescription']()}
					</span>
				</li>
				<li class="flex gap-2">
					<span class="text-primary">•</span>
					<span>
						<strong>{m['essentialsStep.withoutTicketsLabel']()}</strong>
						{m['essentialsStep.withoutTicketsDescription']()}
					</span>
				</li>
			</ul>
		</div>
	</div>
</div>
