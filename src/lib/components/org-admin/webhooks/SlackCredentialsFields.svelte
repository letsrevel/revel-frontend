<script lang="ts">
	import * as m from '$lib/paraglide/messages.js';
	import type { DestinationFormValues, FieldIssue } from '$lib/utils/webhooks';
	import CredentialInput from './CredentialInput.svelte';

	interface Props {
		values: DestinationFormValues;
		editing: boolean;
		errors: { slack_url?: FieldIssue[]; credentials?: FieldIssue[] };
	}

	let { values = $bindable(), editing, errors }: Props = $props();
</script>

<CredentialInput
	id="webhook-slack-url"
	label={m['orgAdminWebhooks.slack_url_label']()}
	bind:value={values.slackUrl}
	required={!editing}
	keepHint={editing}
	placeholder="https://hooks.slack.com/services/…"
	issues={[...(errors.slack_url ?? []), ...(errors.credentials ?? [])]}
/>
