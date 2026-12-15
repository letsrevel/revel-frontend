<script lang="ts">
	import type { PageData } from './$types';
	import EventSeriesLinkCard from '$lib/components/events/EventSeriesLinkCard.svelte';
	import OrganizationInfo from '$lib/components/events/OrganizationInfo.svelte';
	import AttendeeList from '$lib/components/events/AttendeeList.svelte';
	import type { resolveViewerVisibility } from '$lib/utils/event-visibility';

	interface Props {
		data: PageData;
		/** The page's (reactive) event state. */
		event: PageData['event'];
		viewerVisibility: ReturnType<typeof resolveViewerVisibility>;
		/** `mobile` shows below the main column (hidden at lg); `desktop` is the sidebar copy. */
		variant: 'mobile' | 'desktop';
	}

	const { data, event, viewerVisibility, variant }: Props = $props();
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
	/>
</div>
