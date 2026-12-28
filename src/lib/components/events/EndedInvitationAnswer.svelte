<script lang="ts">
	/**
	 * Lets a guest change an earlier answer after the invitation link has ended.
	 * The texts must not say if the person had a "yes", if the event exists, or
	 * if the answer was saved.
	 */
	import * as m from '$lib/paraglide/messages.js';
	import { Button } from '$lib/components/ui/button';
	import { authStore } from '$lib/stores/auth.svelte';
	import GuestRsvpDialog from './GuestRsvpDialog.svelte';

	interface Props {
		eventId: string;
		/** Cloudflare Turnstile site key; null = bot protection off. */
		turnstileSiteKey: string | null;
	}

	const { eventId, turnstileSiteKey }: Props = $props();

	let open = $state(false);

	// Another ended link can reuse this component: its event must not get this form.
	$effect.pre(() => {
		void eventId;
		open = false;
	});
</script>

<!-- The guest endpoint refuses signed-in people. -->
{#if !authStore.isAuthenticated}
	<div class="flex flex-col items-center gap-3 text-center">
		<p class="text-sm text-muted-foreground">{m['errorPage.changeAnswerHint']()}</p>
		<Button variant="outline" class="w-full sm:w-auto" onclick={() => (open = true)}>
			{m['errorPage.changeAnswer']()}
		</Button>
	</div>

	<!-- A new dialog for each event, so a late answer cannot show in the next one. -->
	{#key eventId}
		<GuestRsvpDialog
			bind:open
			{eventId}
			{turnstileSiteKey}
			allowYes={false}
			onClose={() => (open = false)}
		/>
	{/key}
{/if}
