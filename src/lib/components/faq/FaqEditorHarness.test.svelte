<script lang="ts">
	import FaqEditor from './FaqEditor.svelte';
	import { entriesToRows, type FaqRow } from './faq-rows';
	import type { FaqEntry } from '$lib/api/generated/types.gen';

	interface Props {
		initial?: FaqEntry[];
		attempted?: boolean;
	}
	const { initial = [], attempted = false }: Props = $props();
	// svelte-ignore state_referenced_locally
	let rows = $state<FaqRow[]>(entriesToRows(initial));
</script>

<FaqEditor bind:rows {attempted} />
<output data-testid="questions">{JSON.stringify(rows.map((r) => r.question))}</output>
