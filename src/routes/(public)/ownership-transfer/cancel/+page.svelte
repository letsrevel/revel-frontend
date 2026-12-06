<script lang="ts">
	import * as m from '$lib/paraglide/messages.js';
	import TransferLinkAction from '$lib/components/ownership-transfer/TransferLinkAction.svelte';
	import type { LinkActionData } from '$lib/server/ownership-transfer-link';

	interface Props {
		form: LinkActionData | null | undefined;
	}

	const { form }: Props = $props();
</script>

<svelte:head>
	<title>{m['ownershipTransfer.cancel.pageTitle']()}</title>
</svelte:head>

<TransferLinkAction
	action="cancel"
	title={m['ownershipTransfer.cancel.title']()}
	intro={m['ownershipTransfer.cancel.intro']()}
	submitLabel={m['ownershipTransfer.cancel.submit']()}
	successTitle={m['ownershipTransfer.cancel.successTitle']()}
	successBody={m['ownershipTransfer.cancel.successBody']()}
	{form}
/>
