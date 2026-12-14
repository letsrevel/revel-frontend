<script lang="ts">
	import { page } from '$app/state';
	import type { Snippet } from 'svelte';

	const { children }: { children: Snippet } = $props();
</script>

<!--
	SvelteKit reuses the page component when only a route param changes, so
	component state seeded from `data` (event, tiers, status, dialogs) would
	keep the previous event's content after a client-side navigation (#1468).
	Keying on the params remounts the whole subtree for another event.
-->
{#key `${page.params.org_slug}/${page.params.event_slug}`}
	{@render children()}
{/key}
