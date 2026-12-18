<script lang="ts">
	import { onMount } from 'svelte';
	import * as m from '$lib/paraglide/messages.js';
	import { cn } from '$lib/utils/cn';
	import { toDateTimeLocal, toISOString } from '$lib/utils/datetime';
	import { formatDateTimeReadback } from '$lib/utils/date';

	/**
	 * DateTimePicker Component
	 *
	 * A mobile-friendly datetime picker using native HTML5 input.
	 * Supports validation, min/max constraints, and accessibility.
	 *
	 * @example
	 * ```svelte
	 * <DateTimePicker
	 *   bind:value={eventStartTime}
	 *   label="Event Start Time"
	 *   required
	 *   min={new Date().toISOString()}
	 *   error={errors.startTime}
	 * />
	 * ```
	 */
	interface Props {
		/** ISO 8601 datetime string (YYYY-MM-DDTHH:mm) */
		value?: string;
		/** Unique identifier for the input */
		id?: string;
		/** Label text displayed above the input */
		label?: string;
		/** Placeholder text */
		placeholder?: string;
		/** Whether the field is required */
		required?: boolean;
		/** Whether the field is disabled */
		disabled?: boolean;
		/** Minimum allowed datetime (ISO 8601) */
		min?: string;
		/** Maximum allowed datetime (ISO 8601) */
		max?: string;
		/** Error message to display */
		error?: string;
		/** Id(s) of extra hint elements to announce with the input (space separated) */
		describedBy?: string;
		/** Additional CSS classes */
		class?: string;
		/** Callback fired when value changes */
		onValueChange?: (value: string) => void;
	}

	let {
		value = $bindable(''),
		id,
		label,
		placeholder,
		required = false,
		disabled = false,
		min,
		max,
		error,
		describedBy,
		class: className,
		onValueChange
	}: Props = $props();

	// Generate unique ID if not provided
	const inputId = $derived(id || `datetime-${Math.random().toString(36).substr(2, 9)}`);

	// Note: Using shared utility function toDateTimeLocal from $lib/utils/datetime
	// No local conversion function needed

	// Local value for the input (datetime-local format)
	let localValue = $state(toDateTimeLocal(value));

	// Sync local value with prop value
	$effect(() => {
		const formatted = toDateTimeLocal(value);
		if (formatted !== localValue) {
			localValue = formatted;
		}
	});

	// Unambiguous textual confirmation of the picked value (the native control's
	// own display is browser-locale numeric and can't be restyled).
	const readback = $derived(formatDateTimeReadback(value));

	// DEBUG-1517 (temporary, remove before review): on-screen event log, shown with ?debug1517
	let debug1517 = $state(false);
	let debugEl: HTMLInputElement | undefined = $state();
	let debugLog = $state<string[]>([]);
	onMount(() => {
		debug1517 = new URLSearchParams(window.location.search).has('debug1517');
	});
	function logDebug1517(event: Event): void {
		if (!debug1517) return;
		const t = event.target as HTMLInputElement;
		const v = t.validity;
		const line = `${event.type} iso="${toISOString(t.value)}" state="${value}" local="${localValue}" v="${t.value}" n=${t.valueAsNumber} valid=${v.valid} bad=${v.badInput} under=${v.rangeUnderflow} over=${v.rangeOverflow} step=${v.stepMismatch}`;
		debugLog = [line, ...debugLog].slice(0, 10);
	}

	function handleInput(event: Event): void {
		const target = event.target as HTMLInputElement;
		const newValue = target.value;
		localValue = newValue;

		// Convert to ISO 8601 format with timezone for the parent component
		// iOS Safari may fire only `change` (not `input`) when the wheel picker closes,
		// so this handler runs for both events; skip the duplicate notification.
		const isoValue = toISOString(newValue) || '';
		if (isoValue === value) return;
		value = isoValue;
		onValueChange?.(isoValue);
	}

	function handleKeydown(event: KeyboardEvent): void {
		// Enter confirms the current value and dismisses the native picker popup,
		// rather than submitting the surrounding form. (revel-frontend#446)
		if (event.key === 'Enter') {
			event.preventDefault();
			(event.currentTarget as HTMLInputElement).blur();
		}
	}
</script>

<div class={cn('min-w-0 space-y-2', className)}>
	{#if label}
		<label for={inputId} class="block text-sm font-medium text-gray-900 dark:text-gray-100">
			{label}
			{#if required}
				<span class="text-destructive" aria-label={m['dateTimePicker.required']()}>*</span>
			{/if}
		</label>
	{/if}

	<input
		type="datetime-local"
		id={inputId}
		name={inputId}
		bind:value={localValue}
		oninput={(e) => {
			logDebug1517(e);
			handleInput(e);
		}}
		onchange={(e) => {
			logDebug1517(e);
			handleInput(e);
		}}
		onblur={logDebug1517}
		onfocus={logDebug1517}
		bind:this={debugEl}
		onkeydown={handleKeydown}
		{placeholder}
		{required}
		{disabled}
		min={toDateTimeLocal(min)}
		max={toDateTimeLocal(max)}
		aria-invalid={!!error}
		aria-describedby={[error ? `${inputId}-error` : '', describedBy ?? '']
			.filter(Boolean)
			.join(' ') || undefined}
		class={cn(
			'h-10 w-full min-w-0 max-w-full rounded-md border-2 px-3 py-2 text-sm transition-colors',
			'bg-white text-gray-900 dark:bg-gray-800 dark:text-gray-100',
			'placeholder:text-muted-foreground',
			'focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary focus:ring-offset-2',
			'disabled:cursor-not-allowed disabled:opacity-50',
			error
				? 'border-destructive focus:border-destructive focus:ring-destructive'
				: 'border-gray-300 dark:border-gray-600'
		)}
	/>

	{#if debug1517}
		<!-- DEBUG-1517 -->
		<div
			class="break-all rounded border border-dashed p-2 font-mono text-xs"
			data-testid="debug-1517"
		>
			<div>
				state="{value}" local="{localValue}" min="{debugEl?.min}" max="{debugEl?.max}" step="{debugEl?.step}"
			</div>
			{#each debugLog as line, i (i)}
				<div>{line}</div>
			{/each}
		</div>
	{/if}

	{#if readback}
		<p class="break-words text-sm font-medium text-foreground" data-testid="datetime-readback">
			{m['dateTimePicker.selectedDate']({ value: readback })}
		</p>
	{/if}

	{#if error}
		<p id="{inputId}-error" class="text-sm text-destructive" role="alert">
			{error}
		</p>
	{/if}
</div>
