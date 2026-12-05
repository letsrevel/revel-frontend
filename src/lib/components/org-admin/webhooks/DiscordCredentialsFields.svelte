<script lang="ts">
	import * as m from '$lib/paraglide/messages.js';
	import type { DestinationFormValues, FieldIssue } from '$lib/utils/webhooks';
	import CredentialInput from './CredentialInput.svelte';

	interface Props {
		values: DestinationFormValues;
		editing: boolean;
		errors: {
			discord_url?: FieldIssue[];
			discord_thread_id?: FieldIssue[];
			credentials?: FieldIssue[];
		};
	}

	let { values = $bindable(), editing, errors }: Props = $props();
</script>

<CredentialInput
	id="webhook-discord-url"
	label={m['orgAdminWebhooks.discord_url_label']()}
	bind:value={values.discordUrl}
	required={!editing}
	keepHint={editing}
	placeholder="https://discord.com/api/webhooks/…"
	issues={[...(errors.discord_url ?? []), ...(errors.credentials ?? [])]}
/>
<CredentialInput
	id="webhook-discord-thread"
	label={m['orgAdminWebhooks.discord_thread_label']()}
	bind:value={values.discordThreadId}
	secret={false}
	keepHint={editing}
	hint={m['orgAdminWebhooks.discord_thread_hint']()}
	issues={errors.discord_thread_id}
/>
