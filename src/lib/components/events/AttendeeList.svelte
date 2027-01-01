<script lang="ts">
	import { resolve } from '$app/paths';
	import * as m from '$lib/paraglide/messages.js';
	import { browser } from '$app/environment';
	import { onMount, tick } from 'svelte';
	import { createInfiniteQuery, createQuery } from '@tanstack/svelte-query';
	import {
		eventpublicdetailsGetEventAttendees,
		eventpublicdetailsGetPronounDistribution
	} from '$lib/api';
	import type { OrganizationRole, VisibilityPreference } from '$lib/api/generated/types.gen';
	import { Users, ChevronDown, ChevronUp, Loader2, Settings, BarChart3, X } from '@lucide/svelte';
	import StatusBadge from '$lib/components/common/StatusBadge.svelte';
	import {
		dismissWarning,
		isWarningDismissed,
		loadDismissed
	} from '$lib/utils/admin-warnings/dismissed.svelte';
	import { HIDDEN_HINT_ID, HIDDEN_HINT_SCOPE } from './hidden-host-hint';
	import UserAvatar from '$lib/components/common/UserAvatar.svelte';
	import { slide } from 'svelte/transition';
	import PronounDistributionChart from '$lib/components/common/PronounDistributionChart.svelte';

	interface Props {
		eventId: string;
		/**
		 * Total attendees, or nullish when the event withholds the count (#825).
		 * Withheld means "do not state a number" — the list itself is gated
		 * separately by `show_attendee_list`, so it may still have entries.
		 */
		totalAttendees: number | null | undefined;
		isAuthenticated: boolean;
		/**
		 * `visibility_settings.show_attendee_list` (#825). When the organizer hides
		 * the guest list the backend serves an empty page, so this only saves a
		 * pointless request and lets the "hidden" copy appear without a spinner —
		 * the gate itself is enforced server-side.
		 */
		listDisclosed?: boolean;
		userVisibility?: VisibilityPreference | null;
		showPronounDistribution?: boolean;
		/** From `showsHiddenFromGuestsHint`; a dismissal still hides the hint. */
		showHiddenHint?: boolean;
	}

	const {
		eventId,
		totalAttendees,
		isAuthenticated,
		listDisclosed = true,
		userVisibility = null,
		showPronounDistribution: canShowPronounDistribution = false,
		showHiddenHint = false
	}: Props = $props();

	// localStorage is only readable after mount; the hint waits so it does not flash.
	let mounted = $state(false);
	onMount(() => {
		loadDismissed();
		mounted = true;
	});
	const hintVisible = $derived(
		mounted && showHiddenHint && !isWarningDismissed(HIDDEN_HINT_SCOPE, HIDDEN_HINT_ID)
	);

	let settingsLink = $state<HTMLAnchorElement>();

	function dismissHint() {
		// The button goes away with the hint, so move focus to the setting link first.
		settingsLink?.focus();
		dismissWarning(HIDDEN_HINT_SCOPE, HIDDEN_HINT_ID);
	}

	function getRoleLabel(role: OrganizationRole): string {
		return role === 'owner' ? m['attendeeList.roleHost']() : m['attendeeList.roleStaff']();
	}

	// Build settings URL with redirect back to current page
	const settingsUrl = $derived.by(() => {
		if (browser) {
			return `${resolve('/(auth)/account/settings', {})}?redirect=${encodeURIComponent(window.location.pathname)}`;
		}
		return resolve('/(auth)/account/settings', {});
	});

	// Map visibility preference to translation key
	function getVisibilityLabel(visibility: VisibilityPreference): string {
		switch (visibility) {
			case 'always':
				return m['attendeeList.visibilityAlways']();
			case 'never':
				return m['attendeeList.visibilityNever']();
			case 'to_members':
				return m['attendeeList.visibilityToMembers']();
			case 'to_invitees':
				return m['attendeeList.visibilityToInvitees']();
			case 'to_both':
				return m['attendeeList.visibilityToBoth']();
			default:
				return m['attendeeList.visibilityNever']();
		}
	}

	// Fetch attendees with a large page size to cover most cases
	const PAGE_SIZE = 100;
	let showAll = $state(false);
	let pronounSectionExpanded = $state(false);

	// Query for attendee list
	const attendeesQuery = createInfiniteQuery(() => ({
		queryKey: ['event-attendees', eventId],
		initialPageParam: 1,
		queryFn: async ({ pageParam }) => {
			const response = await eventpublicdetailsGetEventAttendees({
				path: { event_id: eventId },
				query: { page: pageParam, page_size: PAGE_SIZE }
			});

			if (!response.data) {
				throw new Error('Failed to load attendees');
			}

			return response.data;
		},
		getNextPageParam: (lastPage, _pages, lastPageParam: number) =>
			lastPage.next ? lastPageParam + 1 : undefined,
		enabled: isAuthenticated && listDisclosed
	}));

	// Query for pronoun distribution (only fetched when expanded)
	const pronounQuery = createQuery(() => ({
		queryKey: ['event-pronoun-distribution', eventId],
		queryFn: async () => {
			const response = await eventpublicdetailsGetPronounDistribution({
				path: { event_id: eventId }
			});

			if (!response.data) {
				throw new Error('Failed to load pronoun distribution');
			}

			return response.data;
		},
		enabled: isAuthenticated && canShowPronounDistribution && pronounSectionExpanded
	}));

	// Derived state for attendees
	const attendees = $derived(attendeesQuery.data?.pages.flatMap((page) => page.results) ?? []);
	const visibleCount = $derived(attendees.length);
	const hasMore = $derived(attendeesQuery.hasNextPage);
	// With the total withheld we cannot say how many are not shown; 0 suppresses
	// every "+N more" affordance rather than inventing a difference.
	const hiddenCount = $derived(totalAttendees == null ? 0 : totalAttendees - visibleCount);

	/**
	 * Derived state for pronouns — only when real numbers came back.
	 *
	 * Since #825 the totals are withheld (`null`) when the event hides attendee
	 * counts, and the distribution is served empty alongside them. `null` here
	 * renders the existing "no data" state instead of a chart zeroed out of
	 * thin air.
	 */
	const pronounStats = $derived.by(() => {
		const data = pronounQuery.data;
		if (!data) return null;
		const { total_attendees, total_with_pronouns, total_without_pronouns } = data;
		if (total_attendees == null || total_with_pronouns == null || total_without_pronouns == null) {
			return null;
		}
		if (total_attendees <= 0) return null;
		return {
			distribution: data.distribution ?? [],
			totalAttendees: total_attendees,
			totalWithPronouns: total_with_pronouns,
			totalWithoutPronouns: total_without_pronouns
		};
	});

	let list = $state<HTMLDivElement>();
	let loadMoreButton = $state<HTMLButtonElement>();
	// The button stays until both reads are done, so that it keeps the focus.
	let loadingMore = $state(false);
	const busy = $derived(loadingMore || attendeesQuery.isFetching);

	async function loadMore() {
		// The button stays focusable while it loads, so ignore a second press here.
		if (!hasMore || busy) return;
		const shownBefore = attendees.length;
		loadingMore = true;
		// A click or scroll elsewhere leaves the focus on the body too, so watch for it.
		let movedOn = false;
		const watch = (event: Event) => {
			if (!loadMoreButton?.contains(event.target as Node)) movedOn = true;
		};
		document.addEventListener('pointerdown', watch, true);
		document.addEventListener('wheel', watch, true);
		await attendeesQuery.fetchNextPage();
		// The API gives no id per person, and people can move between the pages. Read all pages
		// again, once. This also removes the button when the next page does not exist any more.
		const { data } = await attendeesQuery.refetch();
		// Do not take the focus from a person who moved on during the request.
		const stayed =
			!movedOn && [loadMoreButton, document.body].some((el) => el === document.activeElement);
		document.removeEventListener('pointerdown', watch, true);
		document.removeEventListener('wheel', watch, true);
		loadingMore = false;
		// The last page removes the button, so move focus to the first new person.
		if (stayed && data && !data.pages.at(-1)?.next) {
			await tick();
			const rows = list?.querySelectorAll<HTMLElement>('[data-attendee]');
			(rows?.[shownBefore] ?? rows?.[rows.length - 1])?.focus();
		}
	}
</script>

{#if isAuthenticated && (totalAttendees == null || totalAttendees > 0)}
	<section class="rounded-lg border bg-card p-6 text-card-foreground shadow-sm">
		<div class="mb-4 flex items-center gap-2">
			<Users class="h-5 w-5 text-muted-foreground" aria-hidden="true" />
			<h2 class="text-xl font-extrabold">{m['attendeeList.whosComing']()}</h2>
			{#if totalAttendees != null}
				<span class="text-sm text-muted-foreground">({totalAttendees})</span>
			{/if}
		</div>

		{#if !listDisclosed}
			<!-- Guest list withheld by the event (#825). Same copy as an empty list:
			     the two are indistinguishable to a guest by design. -->
			<p class="text-sm text-muted-foreground">
				{m['attendeeList.listHidden']()}
			</p>
		{:else if attendeesQuery.isLoading}
			<div class="flex items-center justify-center py-8">
				<Loader2 class="h-6 w-6 animate-spin text-muted-foreground" aria-hidden="true" />
				<span class="sr-only">{m['attendeeList.loadingAttendees']()}</span>
			</div>
		{:else if attendeesQuery.isError && attendees.length === 0}
			<div class="rounded-md bg-destructive/10 p-4 text-sm text-destructive">
				<p>{m['attendeeList.failedToLoad']()}</p>
			</div>
		{:else if attendees.length === 0}
			<p class="text-sm text-muted-foreground">
				{m['attendeeList.listHidden']()}
			</p>
		{:else}
			<!-- Attendee list -->
			<div class="space-y-3" bind:this={list}>
				{#each showAll ? attendees : attendees.slice(0, 10) as attendee, index (index)}
					<div
						class="flex items-start gap-3 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
						data-attendee
						tabindex="-1"
					>
						<UserAvatar
							profilePictureUrl={attendee.profile_picture_url}
							previewUrl={attendee.profile_picture_preview_url}
							thumbnailUrl={attendee.profile_picture_thumbnail_url}
							displayName={attendee.display_name}
							size="md"
							class="shrink-0"
							clickable={true}
						/>

						<!-- Attendee info -->
						<div class="min-w-0 flex-1">
							<div class="flex items-center gap-2">
								<p class="min-w-0 truncate font-bold">{attendee.display_name}</p>
								{#if attendee.role}
									<StatusBadge
										tone={attendee.role === 'owner' ? 'brand' : 'info'}
										label={getRoleLabel(attendee.role)}
										size="sm"
										class="shrink-0"
									/>
								{/if}
							</div>
							{#if attendee.pronouns}
								<p class="text-sm text-muted-foreground [overflow-wrap:anywhere]">
									({attendee.pronouns})
								</p>
							{/if}
						</div>
					</div>
				{/each}

				<!-- Show more button -->
				{#if !showAll && (attendees.length > 10 || hasMore)}
					<button
						type="button"
						class="flex w-full items-center justify-center gap-2 rounded-md border border-input bg-background px-4 py-2 text-sm font-medium transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50"
						onclick={() => (showAll = true)}
					>
						<span>
							{#if hiddenCount > 0}
								{m['attendeeList.showAllWithCount']({ count: hiddenCount })}
							{:else}
								{m['attendeeList.showAll']()}
							{/if}
						</span>
						<ChevronDown class="h-4 w-4" aria-hidden="true" />
					</button>
				{/if}

				<!-- Load more button (for pagination) -->
				{#if showAll && (hasMore || loadingMore)}
					<button
						bind:this={loadMoreButton}
						type="button"
						class="flex w-full items-center justify-center gap-2 rounded-md border border-input bg-background px-4 py-2 text-sm font-medium transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 aria-disabled:opacity-50"
						onclick={loadMore}
						aria-disabled={busy}
					>
						{#if busy}
							<Loader2 class="h-4 w-4 animate-spin" aria-hidden="true" />
							<span>{m['attendeeList.loading']()}</span>
						{:else}
							<span>{m['attendeeList.loadMore']()}</span>
						{/if}
					</button>
				{/if}

				<!-- Hidden attendees note -->
				{#if !hasMore && hiddenCount > 0}
					<p class="pt-2 text-center text-sm text-muted-foreground">
						{hiddenCount === 1
							? m['attendeeList.notShownSingular']({ count: hiddenCount })
							: m['attendeeList.notShownPlural']({ count: hiddenCount })}
					</p>
				{/if}
			</div>
		{/if}

		<!-- Pronoun Distribution Toggle -->
		{#if canShowPronounDistribution}
			<div class="mt-4 border-t pt-4">
				<button
					type="button"
					class="flex w-full items-center justify-between gap-2 text-sm text-muted-foreground transition-colors hover:text-foreground"
					onclick={() => (pronounSectionExpanded = !pronounSectionExpanded)}
					aria-expanded={pronounSectionExpanded}
					aria-controls="pronoun-distribution"
				>
					<span class="flex items-center gap-2">
						<BarChart3 class="h-4 w-4" aria-hidden="true" />
						{m['pronounDistribution.title']()}
					</span>
					{#if pronounSectionExpanded}
						<ChevronUp class="h-4 w-4" aria-hidden="true" />
					{:else}
						<ChevronDown class="h-4 w-4" aria-hidden="true" />
					{/if}
				</button>

				<!-- Pronoun Distribution Content -->
				{#if pronounSectionExpanded}
					<div id="pronoun-distribution" class="mt-3" transition:slide={{ duration: 200 }}>
						{#if pronounQuery.isLoading}
							<div class="flex items-center justify-center py-4">
								<Loader2 class="h-5 w-5 animate-spin text-muted-foreground" aria-hidden="true" />
								<span class="sr-only">{m['pronounDistribution.loading']()}</span>
							</div>
						{:else if pronounQuery.isError}
							<p class="text-sm text-destructive">{m['pronounDistribution.error']()}</p>
						{:else if !pronounStats}
							<p class="text-sm text-muted-foreground">{m['pronounDistribution.noAttendees']()}</p>
						{:else}
							<PronounDistributionChart
								distribution={pronounStats.distribution}
								totalAttendees={pronounStats.totalAttendees}
								totalWithPronouns={pronounStats.totalWithPronouns}
								totalWithoutPronouns={pronounStats.totalWithoutPronouns}
							/>
						{/if}
					</div>
				{/if}
			</div>
		{/if}

		<!-- User visibility settings info -->
		{#if userVisibility}
			<div class="mt-4 border-t pt-4">
				{#if hintVisible}
					<div
						class="mb-3 flex items-start gap-2 rounded-md border bg-muted p-3 text-sm"
						data-testid="hidden-from-guests-hint"
					>
						<div class="min-w-0 flex-1">
							<p>{m['attendeeList.hiddenHint']()}</p>
							<!-- eslint-disable svelte/no-navigation-without-resolve -- resolve()-derived value -->
							<a
								href={settingsUrl}
								class="font-medium text-foreground underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
							>
								{m['attendeeList.hiddenHintLink']()}
							</a>
							<!-- eslint-enable svelte/no-navigation-without-resolve -->
						</div>
						<button
							type="button"
							class="-m-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-md hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
							aria-label={m['attendeeList.hiddenHintDismiss']()}
							onclick={dismissHint}
						>
							<X class="h-4 w-4" aria-hidden="true" />
						</button>
					</div>
				{/if}
				<div class="flex items-center justify-between gap-2 text-sm">
					<div class="flex items-center gap-2 text-muted-foreground">
						<Settings class="h-4 w-4" aria-hidden="true" />
						<span>
							{m['attendeeList.yourVisibility']()}:
							<span class="font-medium text-foreground">{getVisibilityLabel(userVisibility)}</span>
						</span>
					</div>
					<!-- eslint-disable svelte/no-navigation-without-resolve -- resolve()-derived value; the $derived wrapper prevents the rule from tracing it to resolve() -->
					<a
						bind:this={settingsLink}
						href={settingsUrl}
						class="text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
					>
						{m['attendeeList.manageVisibility']()}
					</a>
					<!-- eslint-enable svelte/no-navigation-without-resolve -->
				</div>
			</div>
		{/if}
	</section>
{/if}
