<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import AuthLayout from '$lib/components/common/AuthLayout.svelte';
	import { authStore } from '$lib/stores/auth.svelte';
	import { loginHrefFor } from '$lib/utils/safe-redirect';

	interface Props {
		children: import('svelte').Snippet;
	}

	const { children }: Props = $props();

	// #1089: the server let this page through (its access cookie had not expired),
	// but the refresh endpoint then refused the session (after the #950 heal retry,
	// so never a transient failure or a concurrent rotation). Send the user to sign
	// in on this host instead of showing an empty signed-in shell.
	$effect(() => {
		if (!authStore.sessionRefused) return;
		// eslint-disable-next-line svelte/no-navigation-without-resolve -- loginHrefFor() wraps resolve(); it only appends the query
		void goto(loginHrefFor(page.url), { replaceState: true });
	});
</script>

<AuthLayout>
	{@render children()}
</AuthLayout>
