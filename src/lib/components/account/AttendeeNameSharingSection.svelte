<script lang="ts">
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import { Loader2, UserRound } from '@lucide/svelte';
	import * as m from '$lib/paraglide/messages.js';
	import { Checkbox } from '$lib/components/ui/checkbox';
	import { Label } from '$lib/components/ui/label';
	import { Button } from '$lib/components/ui/button';
	import SectionHeader from '$lib/components/common/SectionHeader.svelte';

	interface Props {
		/** The saved choice; `null` when it could not be loaded (no toggle is shown). */
		shared: boolean | null;
	}

	const { shared }: Props = $props();

	// The draft starts from the saved choice and follows it after a save.
	let draft = $state<boolean | null>(null);
	let isSaving = $state(false);
	let status = $state('');
	let error = $state('');

	// The last value the server confirmed in a save: only a fallback for a reload
	// that could not read the choice (`shared` null). Otherwise `shared` wins, so
	// a later server change always shows.
	let confirmed = $state<boolean | null>(null);
	// Follows the saved value; `update({ reset: false })` reloads it after a save.
	const current = $derived(shared ?? confirmed);
	const checked = $derived(draft ?? current ?? true);
	const dirty = $derived(current !== null && checked !== current);
</script>

<section
	class="mb-12 rounded-lg border border-border bg-card p-6"
	aria-labelledby="attendee-names-title"
	data-testid="attendee-name-sharing"
>
	<div class="flex items-start gap-4">
		<div
			class="flex h-12 w-12 flex-shrink-0 items-center justify-center rounded-full bg-primary/10"
		>
			<UserRound class="h-6 w-6 text-primary" aria-hidden="true" />
		</div>
		<div class="flex-1">
			<SectionHeader
				id="attendee-names-title"
				title={m['accountPrivacyPage.attendeeNames.title']()}
				class="flex-1"
			/>
			<p class="mt-2 text-sm text-muted-foreground">
				{m['accountPrivacyPage.attendeeNames.description']()}
			</p>
			<p class="mt-2 text-sm text-muted-foreground">
				{m['accountPrivacyPage.attendeeNames.objection']()}
			</p>

			{#if current === null}
				<p role="alert" class="mt-4 text-sm font-medium text-destructive">
					{m['accountPrivacyPage.attendeeNames.loadError']()}
				</p>
			{:else}
				<form
					method="POST"
					action="?/setAttendeeNameSharing"
					class="mt-4"
					use:enhance={({ cancel }) => {
						if (isSaving) {
							cancel();
							return;
						}
						isSaving = true;
						status = '';
						error = '';
						return async ({ result, update }) => {
							const saved =
								result.type === 'success' && typeof result.data?.shared === 'boolean'
									? result.data.shared
									: null;
							if (saved !== null) {
								confirmed = saved;
								status = saved
									? m['accountPrivacyPage.attendeeNames.savedOn']()
									: m['accountPrivacyPage.attendeeNames.savedOff']();
							} else {
								error = m['accountPrivacyPage.attendeeNames.saveError']();
							}
							// Keep the draft (the value just saved) until the reload has
							// brought the new `shared`, so the box does not flick back.
							try {
								await update({ reset: false });
							} finally {
								// Also when the reload throws: never leave the control locked.
								if (saved !== null) draft = null;
								isSaving = false;
							}
						};
					}}
				>
					<input type="hidden" name="shared" value={checked ? 'true' : 'false'} />
					<div class="flex items-start gap-3">
						<Checkbox
							id="attendee-names-shared"
							{checked}
							onCheckedChange={(value) => (draft = value === true)}
							disabled={isSaving}
							aria-describedby="attendee-names-help"
							class="mt-0.5"
						/>
						<div>
							<Label for="attendee-names-shared" class="text-sm font-medium">
								{m['accountPrivacyPage.attendeeNames.label']()}
							</Label>
							<p id="attendee-names-help" class="mt-1 text-xs text-muted-foreground">
								{checked
									? m['accountPrivacyPage.attendeeNames.helpOn']()
									: m['accountPrivacyPage.attendeeNames.helpOff']()}
							</p>
						</div>
					</div>
					<div class="mt-4 flex flex-wrap items-center gap-3">
						<Button type="submit" variant="outline" disabled={isSaving || !dirty}>
							{#if isSaving}
								<Loader2 class="h-4 w-4 animate-spin" aria-hidden="true" />
							{/if}
							{m['accountPrivacyPage.attendeeNames.save']()}
						</Button>
					</div>
				</form>
			{/if}

			<div aria-live="polite" role="status" class="mt-3 text-sm text-foreground">{status}</div>
			{#if error}
				<p role="alert" class="mt-3 text-sm font-medium text-destructive">{error}</p>
			{/if}

			<p class="mt-4 text-xs text-muted-foreground">
				<a
					href={resolve('/(public)/legal/privacy', {})}
					class="underline underline-offset-2 hover:text-foreground"
				>
					{m['accountPrivacyPage.attendeeNames.policyLink']()}
				</a>
			</p>
		</div>
	</div>
</section>
