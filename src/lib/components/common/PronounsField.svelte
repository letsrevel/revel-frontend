<script lang="ts">
	/**
	 * Pronouns: the suggestions of the UI language in a select, or free text.
	 * A value that is not in the list opens the text input, so the select never
	 * shows an empty or wrong option for it.
	 */
	import { tick } from 'svelte';
	import * as m from '$lib/paraglide/messages.js';
	import { getLocale } from '$lib/paraglide/runtime.js';
	import { getPronounSuggestions } from '$lib/schemas/pronouns';

	interface Props {
		value: string;
		label: string;
		maxLength: number;
		disabled?: boolean;
		/** Id of the text input; the select gets `${id}-select`. */
		id?: string;
		/** When set, the value is submitted with the form under this name. */
		name?: string;
		error?: string;
		/** Makes the free-text input `required`. */
		requiredCustom?: boolean;
	}

	let {
		value = $bindable(),
		label,
		maxLength,
		disabled = false,
		id = 'pronouns',
		name,
		error,
		requiredCustom = false
	}: Props = $props();

	/** The select's "Custom..." entry. It is never stored in `value`. */
	const CUSTOM = 'custom';

	// The user chose, or typed in, the text input: it stays until they go back.
	let manual = $state(false);
	let input = $state<HTMLInputElement | null>(null);
	let select = $state<HTMLSelectElement | null>(null);

	const options = $derived(getPronounSuggestions(getLocale()));
	const showCustom = $derived(manual || (value !== '' && !options.includes(value)));
	const selectId = $derived(`${id}-select`);
	const errorId = $derived(`${id}-error`);

	const fieldClasses =
		'flex h-10 w-full min-w-0 rounded-md border border-input bg-background px-3 py-2 text-sm transition-colors focus:border-ring focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50';

	async function choose(option: string): Promise<void> {
		if (option !== CUSTOM) {
			value = option;
			return;
		}
		manual = true;
		value = '';
		await tick();
		input?.focus();
	}

	// `manual` changes together with the value. In a later input handler it is too late: an
	// empty value would first swap this input for the select, and the focus would be lost.
	function type(text: string): void {
		manual = true;
		value = text;
	}

	async function backToOptions(): Promise<void> {
		manual = false;
		value = '';
		await tick();
		select?.focus();
	}
</script>

<div class="space-y-2">
	<label for={showCustom ? id : selectId} class="block text-sm font-medium">{label}</label>
	{#if showCustom}
		<div class="space-y-2">
			<input
				bind:this={input}
				{id}
				{name}
				type="text"
				required={requiredCustom}
				bind:value={() => value, type}
				aria-invalid={!!error}
				aria-describedby={error ? errorId : undefined}
				{disabled}
				maxlength={maxLength}
				class="{fieldClasses} placeholder:text-muted-foreground {error ? 'border-destructive' : ''}"
				placeholder={m['profilePage.pronounsPlaceholder']()}
			/>
			<button
				type="button"
				onclick={backToOptions}
				{disabled}
				class="text-sm text-primary underline-offset-4 hover:underline disabled:cursor-not-allowed disabled:opacity-50"
			>
				{m['profilePage.chooseCommonOptions']()}
			</button>
		</div>
	{:else}
		<select
			bind:this={select}
			id={selectId}
			bind:value={() => value, choose}
			aria-invalid={!!error}
			aria-describedby={error ? errorId : undefined}
			{disabled}
			class="{fieldClasses} {error ? 'border-destructive' : ''}"
		>
			<option value="">{m['profilePage.pronounsNotSpecified']()}</option>
			{#each options as option (option)}
				<option value={option}>{option}</option>
			{/each}
			<option value={CUSTOM}>{m['profilePage.pronounsCustomOption']()}</option>
		</select>
		{#if name}
			<input type="hidden" {name} {value} />
		{/if}
	{/if}
	{#if error}
		<p id={errorId} class="text-sm text-destructive" role="alert">{error}</p>
	{/if}
</div>
