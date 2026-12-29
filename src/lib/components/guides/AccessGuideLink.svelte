<script lang="ts">
	import { resolve } from '$app/paths';
	import * as m from '$lib/paraglide/messages.js';

	interface Props {
		organizationSlug: string;
		/** `invitation` opens the guide at its section about invitations. */
		topic: 'event' | 'invitation';
	}

	const { organizationSlug, topic }: Props = $props();

	const guide = $derived(
		resolve('/(auth)/org/[slug]/admin/guides/access', { slug: organizationSlug })
	);
</script>

<!-- A new tab: the forms that show this link can hold changes that are not saved. -->
<!-- eslint-disable svelte/no-navigation-without-resolve -- `guide` comes from resolve() above -->
<a
	class="inline-flex min-h-[44px] items-center rounded-sm text-sm underline underline-offset-2 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
	href={topic === 'invitation' ? `${guide}#invitations` : guide}
	target="_blank"
	rel="noopener"
>
	{topic === 'invitation' ? m['accessGuide.link.invitation']() : m['accessGuide.link.event']()}<span
		class="sr-only"
	>
		&nbsp;{m['eventEditor.opensInNewTab']()}
	</span>
</a>
<!-- eslint-enable svelte/no-navigation-without-resolve -->
