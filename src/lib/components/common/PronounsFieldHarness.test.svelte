<script lang="ts">
	/** A parent with a form around PronounsField, to see what it can read and submit. */
	import { untrack } from 'svelte';
	import PronounsField from './PronounsField.svelte';

	interface Props {
		initial: string;
		label: string;
		name?: string;
		error?: string;
		onValue?: (value: string) => void;
	}

	let { initial, label, name, error, onValue }: Props = $props();

	let value = $state(untrack(() => initial));

	$effect.pre(() => onValue?.(value));
</script>

<form>
	<PronounsField bind:value {label} {name} {error} maxLength={100} />
</form>
