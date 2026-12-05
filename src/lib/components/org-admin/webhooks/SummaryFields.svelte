<script lang="ts">
	import * as m from '$lib/paraglide/messages.js';
	import { Label } from '$lib/components/ui/label';
	import { type DestinationFormValues, type FieldIssue } from '$lib/utils/webhooks';
	import { formatHourOfDay } from '$lib/utils/time-of-day';
	import type { SummaryCadence } from '$lib/api/generated/types.gen';
	import { issueMessage } from './labels';

	interface Props {
		mode?: 'create' | 'edit';
		values: DestinationFormValues;
		/** The persisted destination's time zone (edit mode), read live. */
		storedTimezone?: string | null;
		errors: {
			summary_cadence?: FieldIssue[];
			summary_hour?: FieldIssue[];
			timezone?: FieldIssue[];
			send_empty_summary?: FieldIssue[];
		};
	}

	let { mode = 'create', values = $bindable(), storedTimezone = null, errors }: Props = $props();

	// The API cannot clear a stored timezone (an omitted/null value means "unchanged"), so
	// "Organization default" is offered only when nothing is stored yet or on create.
	// It follows the STORED zone, not the draft: it must not vanish when the user picks a zone,
	// but it must go once a zone is saved.
	const showDefaultZone = $derived(mode === 'create' || storedTimezone == null);
	// Once a zone is stored the default option is gone; the select must not show a hidden option.
	$effect(() => {
		if (storedTimezone && !values.timezone) values.timezone = storedTimezone;
	});

	const selectClass =
		'flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-base ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 md:text-sm';

	const cadences: SummaryCadence[] = ['off', 'daily', 'weekly'];
	const cadenceLabel = (c: SummaryCadence): string =>
		c === 'off'
			? m['orgAdminWebhooks.summary_off']()
			: c === 'daily'
				? m['orgAdminWebhooks.summary_daily']()
				: m['orgAdminWebhooks.summary_weekly']();

	const hours = Array.from({ length: 24 }, (_, h) => h);

	function listTimeZones(): string[] {
		try {
			return Intl.supportedValuesOf('timeZone');
		} catch {
			return [];
		}
	}
	const zones = $derived.by(() => {
		const all = listTimeZones();
		return values.timezone && !all.includes(values.timezone) ? [values.timezone, ...all] : all;
	});

	const hourIssues = $derived(errors.summary_hour ?? []);
	const zoneIssues = $derived(errors.timezone ?? []);
	const cadenceIssues = $derived(errors.summary_cadence ?? []);
	const emptyIssues = $derived(errors.send_empty_summary ?? []);
	// The radio that takes the error (radios do not support aria-invalid, so it gets data-invalid): the checked one, else the first.
	// Hour, zone and send-empty are hidden while cadence is off, so the radios take their errors then.
	const invalidCadence = $derived(
		cadenceIssues.length ||
			(values.summaryCadence === 'off' &&
				(hourIssues.length || zoneIssues.length || emptyIssues.length))
			? cadences.includes(values.summaryCadence)
				? values.summaryCadence
				: cadences[0]
			: null
	);
</script>

<div class="space-y-4">
	<fieldset
		class="space-y-2"
		aria-describedby={cadenceIssues.length ? 'webhook-cadence-error' : undefined}
	>
		<legend class="text-sm font-semibold">{m['orgAdminWebhooks.summary_legend']()}</legend>
		<div class="flex flex-wrap gap-x-6 gap-y-1">
			{#each cadences as c (c)}
				<label class="flex min-h-[2.5rem] cursor-pointer items-center gap-2 text-sm">
					<input
						type="radio"
						name="summary_cadence"
						class="h-4 w-4 accent-primary"
						value={c}
						data-invalid={invalidCadence === c ? 'true' : undefined}
						checked={values.summaryCadence === c}
						onchange={() => (values.summaryCadence = c)}
					/>
					{cadenceLabel(c)}
				</label>
			{/each}
		</div>
		{#if cadenceIssues.length}
			<div id="webhook-cadence-error" class="text-xs font-medium text-destructive">
				{#each cadenceIssues as issue, i (i)}<p>{issueMessage(issue)}</p>{/each}
			</div>
		{/if}
	</fieldset>

	{#if values.summaryCadence !== 'off'}
		<div class="grid gap-4 sm:grid-cols-2">
			<div class="space-y-1.5">
				<Label for="webhook-summary-hour">{m['orgAdminWebhooks.summary_hour_label']()}</Label>
				<select
					id="webhook-summary-hour"
					class={selectClass}
					value={String(values.summaryHour)}
					onchange={(e) => (values.summaryHour = Number(e.currentTarget.value))}
					aria-invalid={hourIssues.length ? 'true' : undefined}
					aria-describedby={hourIssues.length ? 'webhook-summary-hour-error' : undefined}
				>
					{#each hours as h (h)}
						<option value={String(h)}>{formatHourOfDay(h)}</option>
					{/each}
				</select>
				{#if hourIssues.length}
					<div id="webhook-summary-hour-error" class="text-xs font-medium text-destructive">
						{#each hourIssues as issue, i (i)}<p>{issueMessage(issue)}</p>{/each}
					</div>
				{/if}
			</div>
			<div class="space-y-1.5">
				<Label for="webhook-timezone">{m['orgAdminWebhooks.timezone_label']()}</Label>
				<select
					id="webhook-timezone"
					class={selectClass}
					value={values.timezone ?? ''}
					onchange={(e) => (values.timezone = e.currentTarget.value || null)}
					aria-invalid={zoneIssues.length ? 'true' : undefined}
					aria-describedby={zoneIssues.length ? 'webhook-timezone-error' : undefined}
				>
					{#if showDefaultZone}
						<option value="">{m['orgAdminWebhooks.timezone_default']()}</option>
					{/if}
					{#each zones as z (z)}
						<option value={z}>{z}</option>
					{/each}
				</select>
				{#if zoneIssues.length}
					<div id="webhook-timezone-error" class="text-xs font-medium text-destructive">
						{#each zoneIssues as issue, i (i)}<p>{issueMessage(issue)}</p>{/each}
					</div>
				{/if}
			</div>
		</div>
		<label class="flex min-h-[2.5rem] cursor-pointer items-center gap-3 text-sm">
			<input
				type="checkbox"
				class="h-4 w-4 shrink-0 rounded border border-input accent-primary"
				bind:checked={values.sendEmptySummary}
				aria-invalid={emptyIssues.length ? 'true' : undefined}
				aria-describedby={emptyIssues.length ? 'webhook-send-empty-error' : undefined}
			/>
			<span>{m['orgAdminWebhooks.send_empty_summary']()}</span>
		</label>
		{#if emptyIssues.length}
			<div id="webhook-send-empty-error" class="text-xs font-medium text-destructive">
				{#each emptyIssues as issue, i (i)}<p>{issueMessage(issue)}</p>{/each}
			</div>
		{/if}
	{/if}
</div>
