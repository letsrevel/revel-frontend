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
	<title>{m['ownershipTransfer.confirm.pageTitle']()}</title>
</svelte:head>

<TransferLinkAction
	action="confirm"
	title={m['ownershipTransfer.confirm.title']()}
	intro={m['ownershipTransfer.confirm.intro']()}
	submitLabel={m['ownershipTransfer.confirm.submit']()}
	successTitle={m['ownershipTransfer.confirm.successTitle']()}
	successBody={m['ownershipTransfer.confirm.successBody']()}
	{form}
/>
