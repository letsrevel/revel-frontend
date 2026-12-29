<script lang="ts">
	import ConfirmDialog from './ConfirmDialog.svelte';
	import { createConfirm } from './confirm.svelte';

	interface Props {
		results: boolean[];
		/** Late extra text of the first question. */
		note?: Promise<string>;
	}

	const { results, note }: Props = $props();

	const confirm = createConfirm();

	async function ask(message: string, note?: Promise<string>): Promise<void> {
		results.push(await confirm.ask({ message, note, confirmLabel: 'Do it', destructive: true }));
	}
</script>

<button type="button" onclick={() => ask('first', note)}>Ask first</button>
<button type="button" onclick={() => ask('second')}>Ask second</button>
<ConfirmDialog {...confirm.dialogProps} />
