<script lang="ts">
	import { Input } from '$lib/components/ui/input';
	import { Label } from '$lib/components/ui/label';
	import { personErrorText, type Person, type PersonErrors } from '$lib/day-member/person';
	import * as m from '$lib/paraglide/messages.js';

	interface Props {
		/** Makes the ids unique when a page shows several persons. */
		idPrefix: string;
		person: Person;
		onChange: (person: Person) => void;
		errors?: PersonErrors;
		disabled?: boolean;
	}
	const { idPrefix, person, onChange, errors = {}, disabled = false }: Props = $props();

	const fields = $derived([
		{
			key: 'fullName' as const,
			name: 'full_name',
			type: 'text' as const,
			id: `${idPrefix}-full-name`,
			label: m['dayMember.personName']()
		},
		{
			key: 'email' as const,
			name: 'email',
			type: 'email' as const,
			id: `${idPrefix}-email`,
			label: m['dayMember.personEmail']()
		}
	]);
</script>

<div class="space-y-4">
	{#each fields as field (field.key)}
		{@const error = errors[field.key]}
		<div class="space-y-2">
			<Label for={field.id}>{field.label}</Label>
			<!-- autocomplete off: this is the data of another person, not of the visitor. -->
			<Input
				id={field.id}
				name={field.name}
				type={field.type}
				class="h-11"
				autocomplete="off"
				required
				{disabled}
				value={person[field.key]}
				oninput={(event) => onChange({ ...person, [field.key]: event.currentTarget.value })}
				aria-invalid={error ? 'true' : undefined}
				aria-describedby={error ? `${field.id}-error` : undefined}
			/>
			{#if error}
				<p id="{field.id}-error" class="text-sm text-destructive">{personErrorText(error)}</p>
			{/if}
		</div>
	{/each}
</div>
