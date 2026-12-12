<script lang="ts">
	import * as m from '$lib/paraglide/messages.js';
	import { tick } from 'svelte';
	import { UserCircle } from '@lucide/svelte';
	import { Button } from '$lib/components/ui/button';
	import { cn } from '$lib/utils/cn';
	import { getMissingProfileFieldLabel } from '$lib/utils/eligibility';
	import { membershipProfileHref } from '$lib/utils/membership-profile';

	/**
	 * The organization asks for a complete profile before the join (#1455).
	 * One component for every join surface (tier CTA, apply and subscribe
	 * dialogs, the questionnaire page, the invite link), so the wording and the
	 * way back stay the same everywhere. Field labels are the event gate's own
	 * (`getMissingProfileFieldLabel`): one copy for both.
	 */
	interface Props {
		organizationName: string;
		/** `missing_profile_fields` from the verdict; an empty or absent list shows no list. */
		missingFields?: readonly string[] | null;
		/** Where the profile page sends the user after saving (same-origin path). */
		returnPath: string | null;
		/** Heading level of the title: 2 on a page, 3 inside a card or dialog section. */
		headingLevel?: 2 | 3;
		/**
		 * Move focus to the title on mount. Set it when the step REPLACES the
		 * control the user just pressed (a claim or subscribe button), so focus
		 * does not drop to <body> (WCAG 2.4.3).
		 */
		autofocus?: boolean;
		class?: string;
	}

	const {
		organizationName,
		missingFields = null,
		returnPath,
		headingLevel = 3,
		autofocus = false,
		class: className
	}: Props = $props();

	const uid = $props.id();
	const titleId = `${uid}-profile-title`;
	const fields = $derived(missingFields ?? []);
	const href = $derived(membershipProfileHref(returnPath));

	let titleEl = $state<HTMLElement | null>(null);
	$effect(() => {
		if (!autofocus || !titleEl) return;
		const el = titleEl;
		void tick().then(() => el.focus());
	});
</script>

<section
	aria-labelledby={titleId}
	class={cn('space-y-3 rounded-md border border-border bg-card p-4 text-left', className)}
	data-testid="membership-profile-step"
>
	<svelte:element
		this={`h${headingLevel}`}
		bind:this={titleEl}
		id={titleId}
		tabindex={autofocus ? -1 : undefined}
		class="font-bold focus:outline-none"
	>
		{m['membershipProfile.title']({ orgName: organizationName })}
	</svelte:element>
	<p class="text-sm text-muted-foreground">
		{m['membershipProfile.body']({ orgName: organizationName })}
	</p>
	{#if fields.length > 0}
		<ul class="list-disc space-y-0.5 pl-5 text-sm">
			{#each fields as field (field)}
				<li>{getMissingProfileFieldLabel(field)}</li>
			{/each}
		</ul>
	{/if}
	<!-- A real link: it survives middle-click and no-JS, and SvelteKit routes it. -->
	<Button {href}>
		<UserCircle class="h-4 w-4" aria-hidden="true" />
		{m['membershipProfile.cta']()}
	</Button>
</section>
