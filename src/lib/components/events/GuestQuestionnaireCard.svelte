<script lang="ts">
	import * as m from '$lib/paraglide/messages.js';
	import { ClipboardList } from '@lucide/svelte';

	interface Props {
		/** The questionnaire page, built with `resolve()` by `guestQuestionnaireHref`. */
		href: string;
	}

	const { href }: Props = $props();
</script>

<!-- No element ids: the event page renders its sidebar twice. -->
<div class="rounded-md border-2 border-info/40 bg-info/10 p-3">
	<div class="mb-2 flex items-start gap-2 text-foreground">
		<ClipboardList class="mt-0.5 h-5 w-5 shrink-0 text-info" aria-hidden="true" />
		<h3 class="font-extrabold">{m['guestQuestionnaire.cardTitle']()}</h3>
	</div>
	<p class="mb-3 text-sm text-muted-foreground">{m['guestQuestionnaire.cardBody']()}</p>
	<!-- eslint-disable svelte/no-navigation-without-resolve -- the href comes from resolve() -->
	<a
		{href}
		class="flex min-h-11 w-full items-center justify-center rounded-md border-2 border-info bg-info px-4 py-2 text-center text-sm font-bold text-info-foreground transition-colors hover:bg-info/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
	>
		{m['guestQuestionnaire.cardCta']()}
	</a>
	<!-- eslint-enable svelte/no-navigation-without-resolve -->
	<p class="mt-2 text-xs text-muted-foreground">{m['guestQuestionnaire.cardAnswered']()}</p>
</div>
