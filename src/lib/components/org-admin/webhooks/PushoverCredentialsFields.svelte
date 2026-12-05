<script lang="ts">
	import * as m from '$lib/paraglide/messages.js';
	import { Label } from '$lib/components/ui/label';
	import {
		PUSHOVER_PRIORITIES,
		type DestinationFormValues,
		type FieldIssue
	} from '$lib/utils/webhooks';
	import CredentialInput from './CredentialInput.svelte';
	import { issueMessage, pushoverPriorityLabel } from './labels';

	interface Props {
		values: DestinationFormValues;
		editing: boolean;
		errors: {
			pushover_app_token?: FieldIssue[];
			pushover_user_key?: FieldIssue[];
			pushover_priority?: FieldIssue[];
			credentials?: FieldIssue[];
		};
	}

	let { values = $bindable(), editing, errors }: Props = $props();

	// The select works on strings; "" means "keep the stored priority" (edit only).
	const priorityValue = $derived(
		values.pushoverPriority === null ? '' : String(values.pushoverPriority)
	);
	const priorityIssues = $derived(errors.pushover_priority ?? []);

	function onPriorityChange(event: Event): void {
		const raw = (event.currentTarget as HTMLSelectElement).value;
		values.pushoverPriority = raw === '' ? null : Number(raw);
	}
</script>

<CredentialInput
	id="webhook-pushover-app-token"
	label={m['orgAdminWebhooks.pushover_app_token_label']()}
	bind:value={values.pushoverAppToken}
	required={!editing}
	keepHint={editing}
	issues={[...(errors.pushover_app_token ?? []), ...(errors.credentials ?? [])]}
/>
<CredentialInput
	id="webhook-pushover-user-key"
	label={m['orgAdminWebhooks.pushover_user_key_label']()}
	bind:value={values.pushoverUserKey}
	required={!editing}
	keepHint={editing}
	issues={errors.pushover_user_key}
/>
<div class="space-y-1.5">
	<Label for="webhook-pushover-priority">{m['orgAdminWebhooks.pushover_priority_label']()}</Label>
	<select
		id="webhook-pushover-priority"
		class="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-base ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 md:text-sm"
		value={priorityValue}
		onchange={onPriorityChange}
		aria-invalid={priorityIssues.length > 0 ? 'true' : undefined}
		aria-describedby={priorityIssues.length > 0 ? 'webhook-pushover-priority-error' : undefined}
	>
		{#if editing}
			<option value="">{m['orgAdminWebhooks.priority_keep']()}</option>
		{/if}
		{#each PUSHOVER_PRIORITIES as p (p)}
			<option value={String(p)}>{pushoverPriorityLabel(p)}</option>
		{/each}
	</select>
	{#if priorityIssues.length > 0}
		<div id="webhook-pushover-priority-error" class="text-xs font-medium text-destructive">
			{#each priorityIssues as issue, i (i)}<p>{issueMessage(issue)}</p>{/each}
		</div>
	{/if}
</div>
