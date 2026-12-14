<script lang="ts">
	import { page } from '$app/state';
	import type { Snippet } from 'svelte';

	const { children }: { children: Snippet } = $props();
</script>

<!--
	SvelteKit reuses the page component when only the slug changes, so state
	seeded from `data` (organization, filters, pagination) would keep the
	previous organization after a client-side navigation (#1468). Keying on the
	slug remounts the whole subtree for another organization.
-->
{#key page.params.slug}
	{@render children()}
{/key}
