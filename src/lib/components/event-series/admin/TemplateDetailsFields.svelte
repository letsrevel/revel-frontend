<script lang="ts">
	import * as m from '$lib/paraglide/messages.js';
	import { Input } from '$lib/components/ui/input';
	import { Label } from '$lib/components/ui/label';
	import { Textarea } from '$lib/components/ui/textarea';

	interface Props {
		name: string;
		description: string;
		invitationMessage: string;
		disabled: boolean;
	}

	let {
		name = $bindable(),
		description = $bindable(),
		invitationMessage = $bindable(),
		disabled
	}: Props = $props();
</script>

<section class="space-y-4">
	<h3 class="text-sm font-semibold">
		{m['recurringEvents.templateDialog.sections.details']()}
	</h3>
	<div class="space-y-2">
		<Label for="template-name">
			{m['recurringEvents.templateDialog.fields.nameLabel']()}
		</Label>
		<Input
			id="template-name"
			type="text"
			bind:value={name}
			placeholder={m['recurringEvents.templateDialog.fields.namePlaceholder']()}
			maxlength={150}
			{disabled}
			data-testid="template-edit-name"
		/>
	</div>
	<div class="space-y-2">
		<Label for="template-description">
			{m['recurringEvents.templateDialog.fields.descriptionLabel']()}
		</Label>
		<Textarea
			id="template-description"
			bind:value={description}
			placeholder={m['recurringEvents.templateDialog.fields.descriptionPlaceholder']()}
			rows={4}
			{disabled}
			data-testid="template-edit-description"
		/>
	</div>
	<div class="space-y-2">
		<Label for="template-invitation-message">
			{m['recurringEvents.templateDialog.fields.invitationMessageLabel']()}
		</Label>
		<Textarea
			id="template-invitation-message"
			bind:value={invitationMessage}
			placeholder={m['recurringEvents.templateDialog.fields.invitationMessagePlaceholder']()}
			rows={3}
			{disabled}
			data-testid="template-edit-invitation-message"
		/>
	</div>
</section>
