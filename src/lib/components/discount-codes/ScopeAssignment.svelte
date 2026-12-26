<script lang="ts">
	import { createQuery } from '@tanstack/svelte-query';
	import {
		eventpublicdiscoveryListEvents,
		eventseriesListEventSeries,
		eventadminticketsListTicketTiers
	} from '$lib/api/generated/sdk.gen';
	import type {
		EventInListSchema,
		EventSeriesInListSchema,
		TicketTierDetailSchema
	} from '$lib/api/generated/types.gen';
	import { authStore } from '$lib/stores/auth.svelte';
	import { Check, Search, ChevronDown } from '@lucide/svelte';
	import { cn } from '$lib/utils/cn';
	import { formatDate } from '$lib/utils/date';
	import * as m from '$lib/paraglide/messages.js';
	import { SvelteSet } from 'svelte/reactivity';

	export interface DiscountScopeData {
		eventTiers: TicketTierDetailSchema[];
		selectedTiers: TicketTierDetailSchema[];
		tiersLoaded: boolean;
	}

	interface Props {
		organizationId: string;
		selectedSeriesIds?: string[];
		selectedEventIds?: string[];
		selectedTierIds?: string[];
		onSeriesChange?: (ids: string[]) => void;
		onEventsChange?: (ids: string[]) => void;
		onTiersChange?: (ids: string[]) => void;
		/** Emits the scoped event's start (ISO) when exactly one event is selected, else null. */
		onScopedEventDateChange?: (startIso: string | null) => void;
		/**
		 * Reports the tiers in scope: every tier of the selected events, the selected
		 * tiers, and whether the tiers query has succeeded for the current selection
		 * (`false` while it loads or after it fails).
		 */
		onScopeDataChange?: (data: DiscountScopeData) => void;
		disabled?: boolean;
	}

	const {
		organizationId,
		selectedSeriesIds = [],
		selectedEventIds = [],
		selectedTierIds = [],
		onSeriesChange,
		onEventsChange,
		onTiersChange,
		onScopedEventDateChange,
		onScopeDataChange,
		disabled = false
	}: Props = $props();

	const accessToken = $derived(authStore.accessToken);

	// Section expand state
	let seriesOpen = $state(selectedSeriesIds.length > 0);
	let eventsOpen = $state(selectedEventIds.length > 0);
	let tiersOpen = $state(selectedTierIds.length > 0);

	// Search state
	let seriesSearch = $state('');
	let eventsSearch = $state('');
	let tiersSearch = $state('');

	// Local selection sets. Writable $derived: resynced from props when they
	// change, but locally reassignable by the toggle handlers below.
	let seriesSet = $derived(new SvelteSet(selectedSeriesIds));
	let eventsSet = $derived(new SvelteSet(selectedEventIds));
	let tiersSet = $derived(new SvelteSet(selectedTierIds));

	// Fetch series
	const seriesQuery = createQuery<EventSeriesInListSchema[]>(() => ({
		queryKey: ['org-series-for-scope', organizationId],
		queryFn: async () => {
			const response = await eventseriesListEventSeries({
				query: { organization: organizationId, page_size: 100 },
				headers: { Authorization: `Bearer ${accessToken}` }
			});
			if (response.error) throw new Error('Failed to load series');
			return response.data?.results || [];
		}
	}));

	// Fetch events (only ticketed — discount codes don't apply to RSVP-only events)
	const eventsQuery = createQuery<EventInListSchema[]>(() => ({
		queryKey: ['org-events-for-scope', organizationId],
		queryFn: async () => {
			const response = await eventpublicdiscoveryListEvents({
				query: { organization: organizationId, requires_ticket: true, page_size: 100 },
				headers: { Authorization: `Bearer ${accessToken}` }
			});
			if (response.error) throw new Error('Failed to load events');
			return response.data?.results || [];
		}
	}));

	// The events whose tiers did not load in full (failed request or a second page). When
	// there is one, the scope reported to the parent is incomplete and its warnings must stay silent.
	// The list itself keeps its existing behaviour (it shows what did load), and the
	// selection is not pruned: a selected tier can be one that did not load.
	// The ids travel with the data, so a cached key cannot report a partial list as complete.

	// Fetch tiers for selected events
	type TiersResult = { tiers: TicketTierDetailSchema[]; incompleteEventIds: string[] };
	const tiersQuery = createQuery<TiersResult>(() => ({
		queryKey: ['tiers-for-scope', ...Array.from(eventsSet).sort()],
		queryFn: async () => {
			const eventIds = Array.from(eventsSet);
			if (eventIds.length === 0) return { tiers: [], incompleteEventIds: [] };

			const allTiers: TicketTierDetailSchema[] = [];
			const incompleteEventIds: string[] = [];
			for (const eventId of eventIds) {
				const response = await eventadminticketsListTicketTiers({
					path: { event_id: eventId },
					query: { page_size: 100 },
					headers: { Authorization: `Bearer ${accessToken}` }
				});
				if (response.data?.results) {
					allTiers.push(...response.data.results);
				}
				if (!response.data?.results || response.data.next) incompleteEventIds.push(eventId);
			}
			return { tiers: allTiers, incompleteEventIds };
		},
		enabled: eventsSet.size > 0
	}));

	// The event of every tier seen so far: a new selection empties `tiersQuery.data` until it loads.
	const tierEventIds: Record<string, string> = {};
	$effect(() => {
		for (const tier of tiersQuery.data?.tiers ?? []) {
			if (tier.id && tier.event_id) tierEventIds[tier.id] = tier.event_id;
		}
	});

	// Filtered lists
	const filteredSeries = $derived.by(() => {
		const items = seriesQuery.data || [];
		if (!seriesSearch.trim()) return items;
		const q = seriesSearch.toLowerCase();
		return items.filter((s) => s.name.toLowerCase().includes(q));
	});

	const filteredEvents = $derived.by(() => {
		const items = eventsQuery.data || [];
		if (!eventsSearch.trim()) return items;
		const q = eventsSearch.toLowerCase();
		return items.filter((e) => e.name.toLowerCase().includes(q));
	});

	const filteredTiers = $derived.by(() => {
		const items = tiersQuery.data?.tiers ?? [];
		if (!tiersSearch.trim()) return items;
		const q = tiersSearch.toLowerCase();
		return items.filter((t) => t.name.toLowerCase().includes(q));
	});

	// Find event name by id for tier display
	function getEventName(eventId: string | undefined): string {
		if (!eventId) return m['scopeAssignment.unknownEvent']();
		const event = eventsQuery.data?.find((e) => e.id === eventId);
		return event?.name || m['scopeAssignment.unknownEvent']();
	}

	// An event was deselected before its tiers loaded, and a selected tier has no known event.
	// The next result, partial or not, then removes the selected tiers that it does not contain:
	// a tier left behind would keep the code valid for the removed event.
	let pruneNextResult = false;

	// Toggle functions
	function toggleSeries(id: string) {
		if (disabled) return;
		if (seriesSet.has(id)) {
			seriesSet.delete(id);
		} else {
			seriesSet.add(id);
		}
		onSeriesChange?.(Array.from(seriesSet));
	}

	function toggleEvent(id: string) {
		if (disabled) return;
		if (eventsSet.has(id)) {
			// Read both before the key changes.
			const loaded = !!tiersQuery.data;
			const partial = tiersQuery.data?.incompleteEventIds.includes(id);
			eventsSet.delete(id);
			// Remove the tiers of this event. A selected tier of an unknown event can be one that
			// did not load, and nothing would show it any more: remove it when this event loaded in
			// part, or when no event is left. During a load, keep it: the
			// prune below removes it after the next result (known limit: not before).
			const dropUnknown = partial || eventsSet.size === 0;
			for (const tierId of [...tiersSet]) {
				const owner = tierEventIds[tierId];
				if (owner ? owner === id : dropUnknown) tiersSet.delete(tierId);
			}
			if (!loaded && [...tiersSet].some((t) => !tierEventIds[t])) pruneNextResult = true;
			onTiersChange?.(Array.from(tiersSet));
		} else {
			eventsSet.add(id);
		}
		onEventsChange?.(Array.from(eventsSet));

		// Report the scoped event's date so the parent can prefill an expiration default.
		if (eventsSet.size === 1) {
			const scoped = eventsQuery.data?.find((e) => e.id === Array.from(eventsSet)[0]);
			onScopedEventDateChange?.(scoped?.start ?? null);
		} else {
			onScopedEventDateChange?.(null);
		}
	}

	function toggleTier(id: string) {
		if (disabled) return;
		if (tiersSet.has(id)) {
			tiersSet.delete(id);
		} else {
			tiersSet.add(id);
		}
		onTiersChange?.(Array.from(tiersSet));
	}

	// Prune orphan tier IDs when available tiers change (e.g. after event deselected and tiers re-fetched)
	$effect(() => {
		if (!tiersQuery.data) return;
		// A partial list cannot prove that a selected tier is an orphan.
		if (tiersQuery.data.incompleteEventIds.length > 0 && !pruneNextResult) return;
		pruneNextResult = false;
		const validTierIds = new Set(tiersQuery.data.tiers.map((t) => t.id).filter(Boolean));
		const staleIds = [...tiersSet].filter((id) => !validTierIds.has(id));
		if (staleIds.length > 0) {
			for (const id of staleIds) tiersSet.delete(id);
			onTiersChange?.(Array.from(tiersSet));
		}
	});

	// Report the tiers in scope to the parent (read-only: never changes the selection).
	$effect(() => {
		// No event selected: there is nothing to load, so the (empty) scope is final.
		const tiersLoaded =
			eventsSet.size === 0
				? true
				: tiersQuery.isSuccess && tiersQuery.data.incompleteEventIds.length === 0;
		const eventTiers = tiersLoaded ? (tiersQuery.data?.tiers ?? []) : [];
		const selectedTiers = eventTiers.filter((t) => !!t.id && tiersSet.has(t.id));
		onScopeDataChange?.({ eventTiers, selectedTiers, tiersLoaded });
	});

	const hasAnyScope = $derived(seriesSet.size > 0 || eventsSet.size > 0 || tiersSet.size > 0);
</script>

<div class="space-y-4">
	<div>
		<h3 class="text-sm font-medium">{m['discountCodeScope.heading']()}</h3>
		<p class="mt-1 text-xs text-muted-foreground">
			{#if hasAnyScope}
				{m['discountCodeScope.helpScoped']()}
			{:else}
				{m['discountCodeScope.helpOrgWide']()}
			{/if}
		</p>
	</div>

	<!-- Series Section -->
	<div class="rounded-md border">
		<button
			type="button"
			onclick={() => (seriesOpen = !seriesOpen)}
			class="flex w-full items-center justify-between px-4 py-3 text-sm font-medium hover:bg-accent"
			aria-expanded={seriesOpen}
		>
			<span>
				{m['discountCodeScope.seriesHeading']()}
				{#if seriesSet.size > 0}
					<span class="ml-2 rounded-full bg-primary/10 px-2 py-0.5 text-xs text-primary">
						{seriesSet.size}
					</span>
				{/if}
			</span>
			<ChevronDown
				class={cn('h-4 w-4 transition-transform', seriesOpen && 'rotate-180')}
				aria-hidden="true"
			/>
		</button>

		{#if seriesOpen}
			<div class="border-t px-4 py-3">
				<div class="relative mb-3">
					<Search
						class="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
						aria-hidden="true"
					/>
					<input
						type="search"
						bind:value={seriesSearch}
						placeholder={m['discountCodeScope.searchSeriesPlaceholder']()}
						{disabled}
						class="w-full rounded-md border border-input bg-background py-2 pl-10 pr-4 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
						aria-label={m['discountCodeScope.searchSeriesLabel']()}
					/>
				</div>

				<div
					class="max-h-48 overflow-y-auto"
					role="group"
					aria-label={m['scopeAssignment.eventSeriesGroup']()}
				>
					{#if seriesQuery.isLoading}
						<div class="flex items-center justify-center py-4">
							<div
								class="h-5 w-5 animate-spin rounded-full border-2 border-primary border-t-transparent"
							></div>
						</div>
					{:else if filteredSeries.length === 0}
						<p class="py-4 text-center text-sm text-muted-foreground">
							{m['discountCodeScope.noSeriesFound']()}
						</p>
					{:else}
						<ul class="space-y-1">
							{#each filteredSeries as series (series.id)}
								<li>
									<button
										type="button"
										onclick={() => series.id && toggleSeries(series.id)}
										{disabled}
										class={cn(
											'flex w-full items-center gap-3 rounded-md px-3 py-2 text-left text-sm transition-colors hover:bg-accent',
											seriesSet.has(series.id || '') && 'bg-primary/5'
										)}
										role="checkbox"
										aria-checked={seriesSet.has(series.id || '')}
									>
										<div
											class={cn(
												'flex h-4 w-4 shrink-0 items-center justify-center rounded border',
												seriesSet.has(series.id || '')
													? 'border-primary bg-primary'
													: 'border-input'
											)}
										>
											{#if seriesSet.has(series.id || '')}
												<Check class="h-3 w-3 text-primary-foreground" aria-hidden="true" />
											{/if}
										</div>
										<span class="truncate">{series.name}</span>
									</button>
								</li>
							{/each}
						</ul>
					{/if}
				</div>
			</div>
		{/if}
	</div>

	<!-- Events Section -->
	<div class="rounded-md border">
		<button
			type="button"
			onclick={() => (eventsOpen = !eventsOpen)}
			class="flex w-full items-center justify-between px-4 py-3 text-sm font-medium hover:bg-accent"
			aria-expanded={eventsOpen}
		>
			<span>
				{m['discountCodeScope.eventsHeading']()}
				{#if eventsSet.size > 0}
					<span class="ml-2 rounded-full bg-primary/10 px-2 py-0.5 text-xs text-primary">
						{eventsSet.size}
					</span>
				{/if}
			</span>
			<ChevronDown
				class={cn('h-4 w-4 transition-transform', eventsOpen && 'rotate-180')}
				aria-hidden="true"
			/>
		</button>

		{#if eventsOpen}
			<div class="border-t px-4 py-3">
				<div class="relative mb-3">
					<Search
						class="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
						aria-hidden="true"
					/>
					<input
						type="search"
						bind:value={eventsSearch}
						placeholder={m['discountCodeScope.searchEventsPlaceholder']()}
						{disabled}
						class="w-full rounded-md border border-input bg-background py-2 pl-10 pr-4 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
						aria-label={m['discountCodeScope.searchEventsLabel']()}
					/>
				</div>

				<div
					class="max-h-48 overflow-y-auto"
					role="group"
					aria-label={m['scopeAssignment.eventsGroup']()}
				>
					{#if eventsQuery.isLoading}
						<div class="flex items-center justify-center py-4">
							<div
								class="h-5 w-5 animate-spin rounded-full border-2 border-primary border-t-transparent"
							></div>
						</div>
					{:else if filteredEvents.length === 0}
						<p class="py-4 text-center text-sm text-muted-foreground">
							{m['discountCodeScope.noEventsFound']()}
						</p>
					{:else}
						<ul class="space-y-1">
							{#each filteredEvents as event (event.id)}
								<li>
									<button
										type="button"
										onclick={() => event.id && toggleEvent(event.id)}
										{disabled}
										class={cn(
											'flex w-full items-center gap-3 rounded-md px-3 py-2 text-left text-sm transition-colors hover:bg-accent',
											eventsSet.has(event.id || '') && 'bg-primary/5'
										)}
										role="checkbox"
										aria-checked={eventsSet.has(event.id || '')}
									>
										<div
											class={cn(
												'flex h-4 w-4 shrink-0 items-center justify-center rounded border',
												eventsSet.has(event.id || '') ? 'border-primary bg-primary' : 'border-input'
											)}
										>
											{#if eventsSet.has(event.id || '')}
												<Check class="h-3 w-3 text-primary-foreground" aria-hidden="true" />
											{/if}
										</div>
										<div class="min-w-0 flex-1">
											<p class="truncate">{event.name}</p>
											{#if event.start}
												<p class="text-xs text-muted-foreground">
													{formatDate(event.start)}
												</p>
											{/if}
										</div>
									</button>
								</li>
							{/each}
						</ul>
					{/if}
				</div>
			</div>
		{/if}
	</div>

	<!-- Tiers Section (only if events selected) -->
	{#if eventsSet.size > 0}
		<div class="rounded-md border">
			<button
				type="button"
				onclick={() => (tiersOpen = !tiersOpen)}
				class="flex w-full items-center justify-between px-4 py-3 text-sm font-medium hover:bg-accent"
				aria-expanded={tiersOpen}
			>
				<span>
					{m['discountCodeScope.tiersHeading']()}
					{#if tiersSet.size > 0}
						<span class="ml-2 rounded-full bg-primary/10 px-2 py-0.5 text-xs text-primary">
							{tiersSet.size}
						</span>
					{/if}
				</span>
				<ChevronDown
					class={cn('h-4 w-4 transition-transform', tiersOpen && 'rotate-180')}
					aria-hidden="true"
				/>
			</button>

			{#if tiersOpen}
				<div class="border-t px-4 py-3">
					<p class="mb-3 text-xs text-muted-foreground">
						{m['discountCodeScope.tiersHelp']()}
					</p>
					<div class="relative mb-3">
						<Search
							class="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
							aria-hidden="true"
						/>
						<input
							type="search"
							bind:value={tiersSearch}
							placeholder={m['discountCodeScope.searchTiersPlaceholder']()}
							{disabled}
							class="w-full rounded-md border border-input bg-background py-2 pl-10 pr-4 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
							aria-label={m['discountCodeScope.searchTiersLabel']()}
						/>
					</div>

					<div
						class="max-h-48 overflow-y-auto"
						role="group"
						aria-label={m['scopeAssignment.ticketTiersGroup']()}
					>
						{#if tiersQuery.isLoading}
							<div class="flex items-center justify-center py-4">
								<div
									class="h-5 w-5 animate-spin rounded-full border-2 border-primary border-t-transparent"
								></div>
							</div>
						{:else if filteredTiers.length === 0}
							<p class="py-4 text-center text-sm text-muted-foreground">
								{m['discountCodeScope.noTiersFound']()}
							</p>
						{:else}
							<ul class="space-y-1">
								{#each filteredTiers as tier (tier.id)}
									<li>
										<button
											type="button"
											onclick={() => tier.id && toggleTier(tier.id)}
											{disabled}
											class={cn(
												'flex w-full items-center gap-3 rounded-md px-3 py-2 text-left text-sm transition-colors hover:bg-accent',
												tiersSet.has(tier.id || '') && 'bg-primary/5'
											)}
											role="checkbox"
											aria-checked={tiersSet.has(tier.id || '')}
										>
											<div
												class={cn(
													'flex h-4 w-4 shrink-0 items-center justify-center rounded border',
													tiersSet.has(tier.id || '') ? 'border-primary bg-primary' : 'border-input'
												)}
											>
												{#if tiersSet.has(tier.id || '')}
													<Check class="h-3 w-3 text-primary-foreground" aria-hidden="true" />
												{/if}
											</div>
											<div class="min-w-0 flex-1">
												<p class="truncate">{tier.name}</p>
												<p class="text-xs text-muted-foreground">
													{getEventName(tier.event_id)}
													{#if tier.price}
														&middot; {tier.currency} {tier.price}
													{/if}
												</p>
											</div>
										</button>
									</li>
								{/each}
							</ul>
						{/if}
					</div>
				</div>
			{/if}
		</div>
	{/if}
</div>
