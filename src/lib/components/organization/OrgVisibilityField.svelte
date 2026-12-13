<script lang="ts">
	import * as m from '$lib/paraglide/messages.js';
	import type { Visibility } from '$lib/api/generated/types.gen';
	import type { AdminWarning } from '$lib/utils/admin-warnings/types';
	import AdminWarningList from '$lib/components/admin-warnings/AdminWarningList.svelte';

	interface Props {
		value: Visibility;
		warnings: AdminWarning[];
		organizationId: string;
		/** Server refusal for this field (for example: live events need a more visible organization). */
		error?: string;
	}

	let { value = $bindable(), warnings, organizationId, error }: Props = $props();
</script>

<div>
	<label for="visibility" class="block text-sm font-medium">
		{m['orgAdmin.settings.profile.visibilityLabel']()}
	</label>
	<select
		id="visibility"
		name="visibility"
		bind:value
		aria-invalid={error ? 'true' : undefined}
		aria-describedby={error ? 'visibility-error' : undefined}
		class="mt-1 flex w-full rounded-md border-2 border-input bg-background px-3 py-2 text-sm text-foreground transition-colors focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary focus:ring-offset-2"
	>
		<option value="public">{m['orgAdmin.settings.profile.visibilityPublic']()}</option>
		<option value="unlisted">{m['orgAdmin.settings.profile.visibilityUnlisted']()}</option>
		<option value="members-only">
			{m['orgAdmin.settings.profile.visibilityMembersOnly']()}
		</option>
		<option value="staff-only">{m['orgAdmin.settings.profile.visibilityStaffOnly']()}</option>
	</select>
	{#if error}
		<p
			id="visibility-error"
			class="mt-1 text-sm text-destructive"
			role="alert"
			data-testid="org-visibility-error"
		>
			{error}
		</p>
	{/if}
	<p class="mt-1 text-xs text-muted-foreground">
		{#if value === 'public'}
			{m['orgAdmin.settings.profile.visibilityPublicHelp']()}
		{:else if value === 'unlisted'}
			{m['orgAdmin.settings.profile.visibilityUnlistedHelp']()}
		{:else if value === 'members-only'}
			{m['orgAdmin.settings.profile.visibilityMembersOnlyHelp']()}
		{:else if value === 'staff-only'}
			{m['orgAdmin.settings.profile.visibilityStaffOnlyHelp']()}
		{/if}
	</p>
	<AdminWarningList
		{warnings}
		entityId={organizationId}
		fallbackFocusId="visibility"
		label={m['adminWarnings.listLabelNamed']({
			name: m['orgAdmin.settings.profile.visibilityLabel']()
		})}
		testId="org-visibility-warnings"
		class="mt-2"
	/>
</div>
