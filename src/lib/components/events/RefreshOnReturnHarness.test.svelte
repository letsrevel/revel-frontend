<script lang="ts">
	/** Test harness: `refreshOnReturn` needs a component for its effects. */
	import { refreshOnReturn } from './refresh-on-return.svelte';

	const { signedIn, refresh }: { signedIn: boolean; refresh: () => Promise<void> } = $props();
	refreshOnReturn(
		() => signedIn,
		() => refresh()
	);
</script>
