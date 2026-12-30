<script lang="ts">
	/** jsdom stand-in for MarkdownEditor: a plain textarea bound to `value`, mounted synchronously. */
	interface Props {
		id?: string;
		label?: string;
		value?: string;
		placeholder?: string;
		rows?: number;
		disabled?: boolean;
		describedBy?: string;
		error?: string;
		[key: string]: unknown;
	}
	let {
		id,
		label,
		value = $bindable(''),
		placeholder,
		rows,
		disabled,
		describedBy,
		error
	}: Props = $props();
</script>

<label for={id}>{label}</label>
<textarea
	{id}
	{placeholder}
	{rows}
	{disabled}
	aria-describedby={describedBy}
	aria-invalid={error ? true : undefined}
	bind:value></textarea>
{#if error}<p role="alert">{error}</p>{/if}
