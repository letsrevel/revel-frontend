<script lang="ts">
	import * as m from '$lib/paraglide/messages.js';
	import { Input } from '$lib/components/ui/input';
	import { Label } from '$lib/components/ui/label';
	import { Info } from '@lucide/svelte';

	interface Props {
		/** Event-level cap. `null`/`undefined` means no limit. */
		value: number | null | undefined;
		onChange: (value: number | null) => void;
		/** Tiers of the event; those with their own cap are listed below the field. */
		tiers: { name: string; max_tickets_per_user?: number | null }[];
		disabled?: boolean;
	}

	let { value, onChange, tiers, disabled = false }: Props = $props();

	// The string is a free-text buffer while the field has focus: empty and "0" are legal
	// mid-edit states, and settling only happens on blur. Clamping on every keystroke made
	// the value impossible to edit — backspacing the last digit refilled the field with "1"
	// under the caret, so the only possible edit was appending digits to it.
	// Empty means "no limit" (null).
	// svelte-ignore state_referenced_locally
	let maxTicketsInput = $state(value?.toString() ?? '');

	// A committed limit is always a whole positive number. `type="number"` hands us the
	// raw text of anything that parses as a floating-point literal, so "1.5" and "1e2"
	// both arrive verbatim — `parseInt` would silently commit 1 for either.
	function parseWholeTickets(raw: string): number | null {
		const trimmed = raw.trim();
		if (!/^\d+$/.test(trimmed)) return null;
		const num = Number(trimmed);
		return Number.isSafeInteger(num) && num > 0 ? num : null;
	}

	function handleInput(next: string): void {
		maxTicketsInput = next;
		if (next.trim() === '') {
			// Emptying the field is a deliberate "no limit".
			onChange(null);
			return;
		}
		const num = parseWholeTickets(next);
		if (num !== null) onChange(num);
		// Anything else ("0", a half-typed decimal, garbage) commits nothing: the last
		// valid value stands until blur settles the field.
	}

	function handleBlur(): void {
		// Settle whatever is left in the buffer by flooring the number the user actually
		// entered ("05" -> 5, "10.5" -> 10, "1e2" -> 100) rather than truncating a prefix.
		// Empty, zero, negative and unparseable values mean "no limit".
		const trimmed = maxTicketsInput.trim();
		const floored = trimmed === '' ? NaN : Math.floor(Number(trimmed));
		if (Number.isSafeInteger(floored) && floored > 0) {
			maxTicketsInput = String(floored);
			onChange(floored);
		} else {
			maxTicketsInput = '';
			onChange(null);
		}
	}

	const tierOverrides = $derived(
		tiers
			.filter((t) => t.max_tickets_per_user != null)
			.map((t) => `${t.name} (${t.max_tickets_per_user})`)
			.join(', ')
	);
</script>

<div class="space-y-2">
	<Label for="max-tickets-per-user">
		{m['ticketingStep.maxTicketsPerUser']()}
	</Label>
	<Input
		id="max-tickets-per-user"
		type="number"
		min="1"
		placeholder={m['ticketingStep.maxTicketsPlaceholder']()}
		value={maxTicketsInput}
		{disabled}
		oninput={(e) => handleInput(e.currentTarget.value)}
		onblur={handleBlur}
		aria-describedby={tierOverrides
			? 'max-tickets-per-user-hint max-tickets-per-user-overrides'
			: 'max-tickets-per-user-hint'}
		class="max-w-xs"
	/>
	<div class="mt-2 flex items-start gap-2 text-sm text-muted-foreground">
		<Info class="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
		<p id="max-tickets-per-user-hint">
			{m['ticketingStep.maxTicketsPerUserHint']()}
		</p>
	</div>
	{#if tierOverrides}
		<div class="flex items-start gap-2 text-sm text-muted-foreground">
			<Info class="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
			<p id="max-tickets-per-user-overrides" data-testid="max-tickets-tier-overrides">
				{m['ticketingStep.maxTicketsTierOverrides']({ tiers: tierOverrides })}
			</p>
		</div>
	{/if}
</div>
