<script lang="ts">
	import * as m from '$lib/paraglide/messages.js';
	import type { EventCreateSchema } from '$lib/api/generated/types.gen';

	interface Props {
		formData: Partial<EventCreateSchema>;
		onUpdate: (data: Partial<EventCreateSchema>) => void;
	}

	const { formData, onUpdate }: Props = $props();
</script>

<!-- Guests can only answer questionnaires when they can attend without login at all. -->
{#if formData.can_attend_without_login}
	<div class="space-y-2">
		<label
			class="flex cursor-pointer items-center gap-3 rounded-md border border-input p-3 transition-colors hover:bg-accent"
		>
			<input
				type="checkbox"
				checked={formData.accept_guest_questionnaires || false}
				onchange={(e) => onUpdate({ accept_guest_questionnaires: e.currentTarget.checked })}
				class="h-4 w-4 rounded border-input text-primary focus:ring-2 focus:ring-ring"
			/>
			<div class="flex-1">
				<div class="font-medium">{m['guestQuestionnaire.settingLabel']()}</div>
				<div class="text-sm text-muted-foreground">
					{m['guestQuestionnaire.settingHint']()}
				</div>
			</div>
		</label>
	</div>
{/if}
