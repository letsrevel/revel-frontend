<script lang="ts">
	import * as m from '$lib/paraglide/messages.js';
	import { tick } from 'svelte';
	import type { Component } from 'svelte';
	import { Bell, Hash, Loader2, MessageSquare, Pencil, Send, Trash2 } from '@lucide/svelte';
	import type { DestinationSchema, TestSendResultSchema } from '$lib/api/generated/types.gen';
	import StatusBadge from '$lib/components/common/StatusBadge.svelte';
	import { Alert, AlertDescription } from '$lib/components/ui/alert';
	import { Button } from '$lib/components/ui/button';
	import { formatDateTime } from '$lib/utils/date';
	import { formatHourOfDay } from '$lib/utils/time-of-day';
	import {
		DISABLED_BY_ADMIN_REASON,
		DISABLED_BY_ORG_REASON,
		destinationHealth,
		isAwaitingOwnerReview,
		isBlockedForStaff,
		isLockedByRevel,
		isSupportedProvider,
		mapWebhookError
	} from '$lib/utils/webhooks';
	import DeleteDestinationDialog from './DeleteDestinationDialog.svelte';
	import {
		eventTypeLabel,
		formErrorMessage,
		healthLabel,
		healthTone,
		providerLabel,
		testResultMessage
	} from './labels';

	interface Props {
		destination: DestinationSchema;
		/** The current user owns the organization (only the owner can act on a destination in owner review). */
		isOwner?: boolean;
		editHref: string;
		/** Result of the last test send for this destination, if any. */
		testResult?: TestSendResultSchema | null;
		testing?: boolean;
		toggling?: boolean;
		deleting?: boolean;
		/** Error from the last test or toggle action, shown inside the card. */
		actionError?: string | null;
		onTest: () => void;
		onToggle: () => void;
		/** Resolve when the delete succeeded; reject to show the error in the dialog. */
		onDelete: () => void | Promise<unknown>;
		/** Fixed clock for tests. When omitted, the card keeps its own clock. */
		now?: Date;
	}

	const {
		destination,
		isOwner = false,
		editHref,
		testResult = null,
		testing = false,
		toggling = false,
		deleting = false,
		actionError = null,
		onTest,
		onToggle,
		onDelete,
		now
	}: Props = $props();

	const icons: Record<string, Component> = { discord: MessageSquare, slack: Hash, pushover: Bell };

	// The paused badge must end when `paused_until` passes, without a refetch.
	let clock = $state(Date.now());
	$effect(() => {
		if (now) return;
		clock = Date.now();
		if (!destination.paused_until) return;
		const end = new Date(destination.paused_until).getTime();
		let timer: ReturnType<typeof setTimeout> | undefined;
		// setTimeout caps at 2^31-1 ms (~24.8 days): re-arm until the pause has really ended.
		const arm = (): void => {
			const remaining = end - Date.now();
			if (!(remaining > 0)) return;
			timer = setTimeout(
				() => {
					clock = Date.now();
					arm();
				},
				Math.min(remaining + 1000, 2 ** 31 - 1)
			);
		};
		arm();
		return () => clearTimeout(timer);
	});
	const health = $derived(destinationHealth(destination, now ?? new Date(clock)));
	const supported = $derived(isSupportedProvider(destination.provider));
	const lockedByRevel = $derived(isLockedByRevel(destination));
	const awaitingReview = $derived(isAwaitingOwnerReview(destination));
	const staffBlocked = $derived(isBlockedForStaff(destination, isOwner));
	// Unsupported providers (e.g. generic) are read-only here: only Delete is offered.
	const actionsLocked = $derived(lockedByRevel || !supported);
	const Icon = $derived(
		isSupportedProvider(destination.provider) ? icons[destination.provider] : Bell
	);
	const eventLabels = $derived(
		(destination.event_types ?? [])
			.filter((t): t is string => typeof t === 'string')
			.map(eventTypeLabel)
	);
	// The two known reasons are already named by the (localized) health badge; show the
	// backend's English text only for any other reason (e.g. an automatic disable).
	const showRawReason = $derived(
		!!destination.disabled_reason &&
			destination.enabled === false &&
			destination.disabled_reason !== DISABLED_BY_ORG_REASON &&
			destination.disabled_reason !== DISABLED_BY_ADMIN_REASON
	);
	const namesPaused = $derived(
		destination.include_attendee_names && destination.attendee_names_terms_current === false
	);
	const cadenceLine = $derived.by(() => {
		const hour = formatHourOfDay(destination.summary_hour ?? 8);
		if (destination.summary_cadence === 'daily')
			return m['orgAdminWebhooks.card_summary_daily']({ hour });
		if (destination.summary_cadence === 'weekly')
			return m['orgAdminWebhooks.card_summary_weekly']({ hour });
		return m['orgAdminWebhooks.card_summary_off']();
	});

	let deleteOpen = $state(false);
	let deleteTrigger = $state<HTMLButtonElement | null>(null);
	let deleteError = $state<string | null>(null);

	function setDeleteOpen(next: boolean): void {
		deleteOpen = next;
		deleteError = null;
		// Hand focus back to the trigger when the dialog closes without deleting.
		if (!next) void tick().then(() => deleteTrigger?.focus());
	}

	async function confirmDelete(): Promise<void> {
		deleteError = null;
		try {
			await onDelete();
			setDeleteOpen(false);
		} catch (error) {
			const { formError } = mapWebhookError(error);
			deleteError = formErrorMessage(formError?.kind ?? 'unknown');
		}
	}
</script>

<article
	class="space-y-3 rounded-lg border bg-card p-4 text-card-foreground"
	aria-labelledby="destination-{destination.id}-name"
	data-testid="destination-card"
>
	<div class="flex flex-wrap items-start justify-between gap-2">
		<div class="min-w-0 space-y-0.5">
			<h2 id="destination-{destination.id}-name" class="break-words font-bold">
				{destination.name}
			</h2>
			<p class="flex items-center gap-1.5 text-sm text-muted-foreground">
				<Icon class="h-4 w-4 shrink-0" aria-hidden="true" />
				<span>{providerLabel(destination.provider)}</span>
				{#if destination.target_hint}
					<span aria-hidden="true">·</span>
					<span class="break-all" data-testid="target-hint">{destination.target_hint}</span>
				{/if}
			</p>
		</div>
		<StatusBadge tone={healthTone(health)} label={healthLabel(health)} />
	</div>

	<dl class="grid gap-1 text-sm">
		<div class="flex flex-wrap gap-x-2">
			<dt class="font-medium">{m['orgAdminWebhooks.card_events']()}</dt>
			<dd class="text-muted-foreground">
				{eventLabels.length > 0 ? eventLabels.join(', ') : m['orgAdminWebhooks.card_no_events']()}
			</dd>
		</div>
		<div class="flex flex-wrap gap-x-2">
			<dt class="font-medium">{m['orgAdminWebhooks.card_summary']()}</dt>
			<dd class="text-muted-foreground">{cadenceLine}</dd>
		</div>
		{#if health === 'paused' && destination.paused_until}
			<div class="flex flex-wrap gap-x-2">
				<dt class="font-medium">{m['orgAdminWebhooks.card_paused_until']()}</dt>
				<dd class="text-muted-foreground">{formatDateTime(destination.paused_until)}</dd>
			</div>
		{/if}
		{#if showRawReason}
			<div class="flex flex-wrap gap-x-2">
				<dt class="font-medium">{m['orgAdminWebhooks.card_disabled_reason']()}</dt>
				<dd class="text-muted-foreground">{destination.disabled_reason}</dd>
			</div>
		{/if}
	</dl>

	{#if namesPaused}
		<p class="rounded-md border border-highlight p-2 text-sm" data-testid="names-paused">
			{m['orgAdminWebhooks.card_names_paused']()}
		</p>
	{/if}
	{#if !supported}
		<p
			class="rounded-md border p-2 text-sm text-muted-foreground"
			data-testid="unsupported-provider"
		>
			{m['orgAdminWebhooks.unsupported_provider']()}
		</p>
	{/if}
	{#if actionError}
		<Alert variant="destructive" data-testid="webhooks-action-error">
			<AlertDescription>{actionError}</AlertDescription>
		</Alert>
	{/if}
	{#if awaitingReview}
		<p
			id="destination-{destination.id}-review"
			class="rounded-md border border-highlight p-2 text-sm"
			data-testid="owner-review"
		>
			<span class="font-medium">{m['orgAdminWebhooks.card_owner_review']()}</span>
			{#if !isOwner}
				{m['orgAdminWebhooks.card_owner_review_staff']()}
			{:else if supported}
				{m['orgAdminWebhooks.card_owner_review_owner']()}
			{/if}
		</p>
	{/if}
	{#if lockedByRevel}
		<p class="rounded-md border p-2 text-sm text-muted-foreground" data-testid="locked-by-revel">
			{m['orgAdminWebhooks.card_locked_by_revel']()}
		</p>
	{/if}

	<div role="status" aria-live="polite" class="text-sm" data-testid="test-result">
		{#if testResult}
			<p class={testResult.ok ? 'font-medium' : 'font-medium text-destructive'}>
				{testResultMessage(testResult)}
			</p>
		{/if}
	</div>

	<div class="flex flex-wrap gap-2">
		{#if !actionsLocked}
			{#if staffBlocked}
				<Button
					variant="outline"
					size="sm"
					disabled
					aria-describedby="destination-{destination.id}-review"
				>
					<Pencil aria-hidden="true" />
					{m['orgAdminWebhooks.card_edit']()}
					<span class="sr-only">{destination.name}</span>
				</Button>
			{:else}
				<Button variant="outline" size="sm" href={editHref}>
					<Pencil aria-hidden="true" />
					{m['orgAdminWebhooks.card_edit']()}
					<span class="sr-only">{destination.name}</span>
				</Button>
			{/if}
			<Button
				variant="outline"
				size="sm"
				disabled={testing || staffBlocked}
				aria-describedby={staffBlocked ? `destination-${destination.id}-review` : undefined}
				onclick={onTest}
			>
				{#if testing}<Loader2 class="animate-spin" aria-hidden="true" />{:else}<Send
						aria-hidden="true"
					/>{/if}
				{m['orgAdminWebhooks.card_test']()}
				<span class="sr-only">{destination.name}</span>
			</Button>
			<Button
				variant="outline"
				size="sm"
				disabled={toggling || (staffBlocked && destination.enabled === false)}
				aria-describedby={staffBlocked && destination.enabled === false
					? `destination-${destination.id}-review`
					: undefined}
				onclick={onToggle}
			>
				{#if toggling}<Loader2 class="animate-spin" aria-hidden="true" />{/if}
				{destination.enabled === false
					? m['orgAdminWebhooks.card_enable']()
					: m['orgAdminWebhooks.card_disable']()}
				<span class="sr-only">{destination.name}</span>
			</Button>
		{/if}
		<Button
			variant="outline"
			size="sm"
			class="text-destructive"
			bind:ref={deleteTrigger}
			disabled={deleting}
			onclick={() => setDeleteOpen(true)}
		>
			<Trash2 aria-hidden="true" />
			{m['orgAdminWebhooks.card_delete']()}
			<span class="sr-only">{destination.name}</span>
		</Button>
	</div>

	<DeleteDestinationDialog
		open={deleteOpen}
		name={destination.name}
		{deleting}
		error={deleteError}
		onConfirm={confirmDelete}
		onOpenChange={setDeleteOpen}
	/>
</article>
