<script lang="ts">
	import ScheduleEditor from './ScheduleEditor.svelte';
	import type { ScheduleRow } from './schedule-rows';

	interface Props {
		initialRows?: ScheduleRow[];
	}
	const { initialRows = [] }: Props = $props();
	// Test harness: owns the rows like EventEditor does and exposes the bound minutes.
	// svelte-ignore state_referenced_locally
	let rows = $state<ScheduleRow[]>(initialRows);
</script>

<ScheduleEditor bind:rows eventStart="2030-01-01T10:00" />
<output data-testid="duration-minutes">{JSON.stringify(rows.map((r) => r.durationMinutes))}</output>
