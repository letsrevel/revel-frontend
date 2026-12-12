<script lang="ts">
	import * as m from '$lib/paraglide/messages.js';

	interface Props {
		checked?: boolean;
	}

	let { checked = $bindable(false) }: Props = $props();
</script>

<!-- Require a complete profile to join (membership). The page owns the value and
     posts it with the sentinel below, so an unchecked box still reaches the action. -->
<div class="space-y-2">
	<div class="flex items-center gap-2">
		<input type="hidden" name="requires_full_profile_present" value="1" />
		<input
			type="checkbox"
			id="requires_full_profile"
			name="requires_full_profile"
			value="true"
			bind:checked
			aria-describedby="requires_full_profile_help"
			class="h-4 w-4 rounded border-input text-primary focus:ring-2 focus:ring-primary focus:ring-offset-2"
		/>
		<label for="requires_full_profile" class="text-sm font-medium">
			{m['orgAdmin.settings.membership.requireFullProfileLabel']()}
		</label>
	</div>
	<p id="requires_full_profile_help" class="text-xs text-muted-foreground">
		{m['orgAdmin.settings.membership.requireFullProfileHelp']()}
	</p>
</div>
