<script lang="ts">
	import * as m from '$lib/paraglide/messages.js';
	import { cn } from '$lib/utils/cn';
	import { checkInLeadOptions } from './check-in-lead';

	interface Props {
		id: string;
		/** The stored or chosen lead, in minutes. A value outside the presets keeps its own option. */
		leadMinutes: number;
		/** Offers "At an exact time" when set. Leave it out where the API has no exact time. */
		onExact?: () => void;
		exact?: boolean;
		onLead: (minutes: number) => void;
		disabled?: boolean;
		invalid?: boolean;
		describedBy?: string;
		testId?: string;
	}

	const {
		id,
		leadMinutes,
		onExact,
		exact = false,
		onLead,
		disabled = false,
		invalid = false,
		describedBy,
		testId
	}: Props = $props();

	const EXACT = 'exact';
	const options = $derived(checkInLeadOptions(leadMinutes));

	function handleChange(event: Event & { currentTarget: HTMLSelectElement }): void {
		const { value } = event.currentTarget;
		if (value === EXACT) onExact?.();
		else onLead(Number(value));
	}
</script>

<select
	{id}
	value={exact ? EXACT : String(leadMinutes)}
	onchange={handleChange}
	{disabled}
	aria-invalid={invalid ? 'true' : undefined}
	aria-describedby={describedBy}
	data-testid={testId}
	class={cn(
		'flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm transition-colors focus:border-ring focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50',
		invalid && 'border-destructive'
	)}
>
	{#each options as option (option.value)}
		<option value={String(option.value)}>{option.label}</option>
	{/each}
	{#if onExact}
		<option value={EXACT}>{m['checkInLead.exactOption']()}</option>
	{/if}
</select>
