<script lang="ts">
	import * as m from '$lib/paraglide/messages.js';
	import { resolve } from '$app/paths';
	import type { AttendeeNamesTermsSchema, DestinationSchema } from '$lib/api/generated/types.gen';
	import type { DestinationFormValues, FieldIssue } from '$lib/utils/webhooks';
	import { issueMessage } from './labels';

	interface Props {
		values: DestinationFormValues;
		terms: AttendeeNamesTermsSchema | null;
		/** The stored destination (edit mode), to know whether the terms are already accepted. */
		original?: Pick<DestinationSchema, 'include_attendee_names' | 'attendee_names_terms_current'>;
		issues?: FieldIssue[];
	}

	let { values = $bindable(), terms, original, issues = [] }: Props = $props();

	const wasOn = $derived(original?.include_attendee_names === true);
	const stale = $derived(wasOn && original?.attendee_names_terms_current === false);
	// The terms must be (re)accepted when names go on, or are on with an outdated version.
	const needsAcceptance = $derived(values.includeAttendeeNames && (!wasOn || stale));
	const accepted = $derived(values.acceptTermsVersion !== null);
	const invalid = $derived(issues.length > 0);
</script>

{#if terms?.available}
	<fieldset
		class="space-y-3"
		aria-describedby={invalid ? 'webhook-names-error' : 'webhook-names-hint'}
	>
		<legend class="text-sm font-semibold">{m['orgAdminWebhooks.names_legend']()}</legend>
		{#if stale}
			<p class="rounded-md border border-highlight p-3 text-sm" data-testid="names-paused">
				{m['orgAdminWebhooks.names_paused']()}
			</p>
		{/if}
		<label class="flex min-h-[2.5rem] cursor-pointer items-start gap-3 text-sm">
			<input
				type="checkbox"
				class="mt-0.5 h-4 w-4 shrink-0 rounded border border-input accent-primary"
				checked={values.includeAttendeeNames}
				aria-invalid={invalid ? 'true' : undefined}
				onchange={(e) => {
					values.includeAttendeeNames = e.currentTarget.checked;
					if (!e.currentTarget.checked) values.acceptTermsVersion = null;
				}}
			/>
			<span>{m['orgAdminWebhooks.names_label']()}</span>
		</label>
		<p id="webhook-names-hint" class="text-xs text-muted-foreground">
			{m['orgAdminWebhooks.names_hint']()}
		</p>
		{#if needsAcceptance}
			<label class="flex min-h-[2.5rem] cursor-pointer items-start gap-3 text-sm">
				<input
					type="checkbox"
					class="mt-0.5 h-4 w-4 shrink-0 rounded border border-input accent-primary"
					required
					checked={accepted}
					onchange={(e) =>
						(values.acceptTermsVersion = e.currentTarget.checked ? terms.version : null)}
				/>
				<span>
					{m['orgAdminWebhooks.names_accept']({ version: terms.version })}
					<a
						href={resolve('/(public)/legal/terms', {})}
						target="_blank"
						rel="noopener noreferrer"
						class="text-primary underline underline-offset-2"
					>
						{m['orgAdminWebhooks.names_terms_link']()}
						<span class="sr-only">{m['orgAdminWebhooks.opens_new_tab']()}</span>
					</a>
				</span>
			</label>
		{/if}
		{#if invalid}
			<div id="webhook-names-error" class="space-y-0.5 text-xs font-medium text-destructive">
				{#each issues as issue, i (i)}<p>{issueMessage(issue)}</p>{/each}
			</div>
		{/if}
	</fieldset>
{/if}
