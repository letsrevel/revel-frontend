<script lang="ts">
	import * as m from '$lib/paraglide/messages.js';
	import { Eye, EyeOff } from '@lucide/svelte';
	import { Input } from '$lib/components/ui/input';
	import { Label } from '$lib/components/ui/label';
	import { Button } from '$lib/components/ui/button';
	import type { FieldIssue } from '$lib/utils/webhooks';
	import { issueMessage } from './labels';

	interface Props {
		id: string;
		label: string;
		/** Credential value. Lives only in the form's local state. */
		value: string;
		/** Mask the value with a show/hide toggle. */
		secret?: boolean;
		required?: boolean;
		/** Edit mode: an empty input keeps the stored value. */
		keepHint?: boolean;
		hint?: string;
		placeholder?: string;
		issues?: FieldIssue[];
	}

	let {
		id,
		label,
		value = $bindable(),
		secret = true,
		required = false,
		keepHint = false,
		hint,
		placeholder,
		issues = []
	}: Props = $props();

	let shown = $state(false);

	const hintId = $derived(`${id}-hint`);
	const errorId = $derived(`${id}-error`);
	const describedBy = $derived(
		[hint || keepHint ? hintId : null, issues.length > 0 ? errorId : null]
			.filter(Boolean)
			.join(' ') || undefined
	);
</script>

<div class="space-y-1.5">
	<Label for={id}>
		{label}
		{#if required}<span aria-hidden="true" class="text-destructive">*</span>{/if}
	</Label>
	<div class="flex gap-2">
		<Input
			{id}
			bind:value
			type={secret && !shown ? 'password' : 'text'}
			autocomplete="off"
			spellcheck={false}
			autocapitalize="off"
			{required}
			{placeholder}
			aria-invalid={issues.length > 0 ? 'true' : undefined}
			aria-describedby={describedBy}
		/>
		{#if secret}
			<Button
				type="button"
				variant="outline"
				size="icon"
				class="shrink-0"
				aria-pressed={shown}
				aria-label={shown
					? m['orgAdminWebhooks.credential_hide']({ field: label })
					: m['orgAdminWebhooks.credential_show']({ field: label })}
				onclick={() => (shown = !shown)}
			>
				{#if shown}
					<EyeOff class="h-4 w-4" aria-hidden="true" />
				{:else}
					<Eye class="h-4 w-4" aria-hidden="true" />
				{/if}
			</Button>
		{/if}
	</div>
	{#if keepHint || hint}
		<p id={hintId} class="text-xs text-muted-foreground">
			{#if keepHint}{m['orgAdminWebhooks.credential_keep_hint']()}{/if}
			{#if hint}{hint}{/if}
		</p>
	{/if}
	{#if issues.length > 0}
		<div id={errorId} class="space-y-0.5 text-xs font-medium text-destructive">
			{#each issues as issue, i (i)}
				<p>{issueMessage(issue)}</p>
			{/each}
		</div>
	{/if}
</div>
