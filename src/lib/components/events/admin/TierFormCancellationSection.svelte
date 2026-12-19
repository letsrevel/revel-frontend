<script lang="ts">
	import * as m from '$lib/paraglide/messages.js';
	import type { RefundPolicy } from '$lib/api/generated/types.gen';
	import { DurationInput } from '$lib/components/forms';
	import RefundPolicyEditor from './RefundPolicyEditor.svelte';
	import { MAX_CANCELLATION_DEADLINE_MINUTES } from '$lib/utils/refund-minutes';
	import { Undo2 } from '@lucide/svelte';

	type PaymentMethod = 'free' | 'offline' | 'at_the_door' | 'online';

	interface Props {
		paymentMethod: PaymentMethod;
		allowUserCancellation: boolean;
		cancellationDeadlineMinutes: number | null;
		refundPolicy: RefundPolicy | null;
		currencySymbol: string;
		isPending: boolean;
		/** Fired only on organizer interaction with the checkbox (not on programmatic changes). */
		onToggle?: () => void;
		/** Validity of the refund policy editor (only reported for paid tiers). */
		onValidityChange?: (valid: boolean) => void;
		/** Validity of the cancellation deadline (within the backend maximum). */
		onDeadlineValidityChange?: (valid: boolean) => void;
	}

	let {
		paymentMethod,
		allowUserCancellation = $bindable(),
		cancellationDeadlineMinutes = $bindable(),
		refundPolicy = $bindable(),
		currencySymbol,
		isPending,
		onToggle,
		onValidityChange,
		onDeadlineValidityChange
	}: Props = $props();

	const isFree = $derived(paymentMethod === 'free');

	const deadlineTooLong = $derived(
		allowUserCancellation &&
			cancellationDeadlineMinutes !== null &&
			cancellationDeadlineMinutes > MAX_CANCELLATION_DEADLINE_MINUTES
	);

	$effect(() => {
		onDeadlineValidityChange?.(!deadlineTooLong);
	});
</script>

<div class="space-y-4 rounded-lg border border-border bg-muted/30 p-4">
	<div class="flex items-center gap-2 text-sm font-medium">
		<Undo2 class="h-4 w-4 text-primary" aria-hidden="true" />
		{isFree ? m['refundPolicy.sectionTitleFree']() : m['refundPolicy.sectionTitle']()}
	</div>

	<label class="flex cursor-pointer items-start gap-2">
		<input
			type="checkbox"
			bind:checked={allowUserCancellation}
			onchange={() => onToggle?.()}
			disabled={isPending}
			class="mt-0.5 h-4 w-4 rounded border-input text-primary focus:ring-2 focus:ring-primary"
		/>
		<div>
			<span class="text-sm font-medium">
				{m['refundPolicy.allowCancellationLabel']()}
			</span>
			<p class="text-xs text-muted-foreground">
				{isFree
					? m['refundPolicy.allowCancellationHelpFree']()
					: m['refundPolicy.allowCancellationHelp']()}
			</p>
		</div>
	</label>

	{#if allowUserCancellation}
		<DurationInput
			id="cancellation-deadline"
			label={m['refundPolicy.deadlineLabel']()}
			helpText={m['refundPolicy.deadlineHelp']()}
			bind:value={cancellationDeadlineMinutes}
			storageUnit="minutes"
			defaultUnit="days"
			emptyValue={null}
			emptyLabel={m['refundPolicy.deadlineNoLimit']()}
			disabled={isPending}
			error={deadlineTooLong ? m['refundPolicy.validation.deadlineMax']() : undefined}
		/>

		{#if !isFree}
			<RefundPolicyEditor
				value={refundPolicy}
				disabled={isPending}
				{currencySymbol}
				onChange={(next) => (refundPolicy = next)}
				{onValidityChange}
			/>
		{/if}
	{/if}
</div>
