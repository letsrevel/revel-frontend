<script lang="ts">
	import type { PageData } from './$types';
	import EventSeriesLinkCard from '$lib/components/events/EventSeriesLinkCard.svelte';
	import OrganizationInfo from '$lib/components/events/OrganizationInfo.svelte';
	import AttendeeList from '$lib/components/events/AttendeeList.svelte';
	import { resolveViewerVisibility } from '$lib/utils/event-visibility';
	import { showsHiddenFromGuestsHint } from '$lib/components/events/hidden-host-hint';

	interface Props {
		data: PageData;
		/** The page's (reactive) event state. */
		event: PageData['event'];
		/** The page's (reactive) status of this viewer. */
		userStatus: PageData['userStatus'];
		viewerVisibility: ReturnType<typeof resolveViewerVisibility>;
		/** `mobile` shows below the main column (hidden at lg); `desktop` is the sidebar copy. */
		variant: 'mobile' | 'desktop';
	}

	const { data, event, userStatus, viewerVisibility, variant }: Props = $props();

	const showHiddenHint = $derived(
		showsHiddenFromGuestsHint({
			isOwner: data.isOwner,
			isStaff: data.isStaff,
			userVisibility: data.userVisibility,
			userStatus,
			guestsSeeList: resolveViewerVisibility(event.visibility_settings, {}).show_attendee_list
		})
	);
</script>

<div class={variant === 'mobile' ? 'space-y-8 lg:hidden' : 'space-y-6'}>
	<OrganizationInfo
		organization={event.organization}
		isAuthenticated={data.isAuthenticated}
		isMember={data.isMember}
		membershipTier={data.membershipTier}
		membershipStatus={data.membershipStatus}
		isOwner={data.isOwner}
		isStaff={data.isStaff}
	/>

	{#if event.event_series}
		<EventSeriesLinkCard
			series={event.event_series}
			orgSlug={event.organization.slug}
			headingId="series-heading-{variant}"
		/>
	{/if}

	<AttendeeList
		eventId={event.id}
		totalAttendees={event.attendee_count}
		isAuthenticated={data.isAuthenticated}
		listDisclosed={viewerVisibility.show_attendee_list}
		userVisibility={data.userVisibility}
		showPronounDistribution={viewerVisibility.show_pronoun_distribution}
		{showHiddenHint}
	/>
</div>
