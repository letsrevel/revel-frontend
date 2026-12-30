<script lang="ts">
	/** Test harness: the sidebar with a `userStatus` that is really bound, as on the event page. */
	import { untrack, type ComponentProps } from 'svelte';
	import EventActionSidebar from './EventActionSidebar.svelte';

	const { userStatus: initial, ...rest }: ComponentProps<typeof EventActionSidebar> = $props();
	let userStatus = $state(untrack(() => initial));
</script>

<EventActionSidebar {...rest} bind:userStatus />
