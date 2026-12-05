<script lang="ts">
	import * as m from '$lib/paraglide/messages.js';
	import { tick } from 'svelte';
	import { MessageSquare, Hash, Bell, Loader2 } from '@lucide/svelte';
	import type { Component } from 'svelte';
	import type { AttendeeNamesTermsSchema, DestinationSchema } from '$lib/api/generated/types.gen';
	import { Alert, AlertDescription } from '$lib/components/ui/alert';
	import { Button } from '$lib/components/ui/button';
	import { Input } from '$lib/components/ui/input';
	import { Label } from '$lib/components/ui/label';
	import {
		PROVIDERS,
		emptyFormValues,
		formValuesFromDestination,
		type DestinationFormValues,
		type MappedWebhookError,
		type WebhookProvider
	} from '$lib/utils/webhooks';
	import AttendeeNamesField from './AttendeeNamesField.svelte';
	import DiscordCredentialsFields from './DiscordCredentialsFields.svelte';
	import EventTypeChecklist from './EventTypeChecklist.svelte';
	import PushoverCredentialsFields from './PushoverCredentialsFields.svelte';
	import SlackCredentialsFields from './SlackCredentialsFields.svelte';
	import SummaryFields from './SummaryFields.svelte';
	import { formErrorMessage, issueMessage, providerHelp, providerLabel } from './labels';

	interface Props {
		mode: 'create' | 'edit';
		/** Stored destination (edit mode). Carries no credential values. */
		initial?: DestinationSchema;
		/** Event types the API offers. */
		eventTypes: string[];
		terms: AttendeeNamesTermsSchema | null;
		submitting?: boolean;
		/** Result of the last failed submit. A new object re-triggers focus handling. */
		errors?: MappedWebhookError | null;
		onSubmit: (values: DestinationFormValues) => void;
		cancelHref: string;
	}

	const {
		mode,
		initial,
		eventTypes,
		terms,
		submitting = false,
		errors = null,
		onSubmit,
		cancelHref
	}: Props = $props();

	// Credential values live ONLY in this local state: never in a store, URL, toast or log.
	// svelte-ignore state_referenced_locally
	let values = $state<DestinationFormValues>(
		mode === 'edit' && initial ? formValuesFromDestination(initial) : emptyFormValues('discord')
	);

	const editing = $derived(mode === 'edit');
	const fieldErrors = $derived(errors?.fieldErrors ?? {});
	const formError = $derived(errors?.formError ?? null);

	const providerIcons: Record<WebhookProvider, Component> = {
		discord: MessageSquare,
		slack: Hash,
		pushover: Bell
	};

	let formEl = $state<HTMLFormElement | null>(null);
	let alertEl = $state<HTMLElement | null>(null);

	/** Empty every credential input (after a successful save in edit mode). */
	export function clearSecrets(): void {
		values.discordUrl = '';
		values.discordThreadId = '';
		values.slackUrl = '';
		values.pushoverAppToken = '';
		values.pushoverUserKey = '';
		values.pushoverPriority = editing ? null : 0;
	}

	// After a failed submit move focus to the first invalid field, else to the alert.
	$effect(() => {
		if (!errors) return;
		void tick().then(() => {
			const invalid = formEl?.querySelector<HTMLElement>(
				'[aria-invalid="true"], [data-invalid="true"]'
			);
			(invalid ?? alertEl)?.focus();
		});
	});

	function handleSubmit(event: SubmitEvent): void {
		event.preventDefault();
		if (submitting) return;
		onSubmit($state.snapshot(values));
	}
</script>

<form bind:this={formEl} onsubmit={handleSubmit} class="space-y-8" novalidate={false}>
	{#if formError}
		<Alert variant="destructive" bind:ref={alertEl} tabindex={-1} data-testid="webhook-form-error">
			<AlertDescription>{formErrorMessage(formError.kind)}</AlertDescription>
		</Alert>
	{/if}

	{#if !editing}
		<fieldset class="space-y-3">
			<legend class="text-sm font-semibold">{m['orgAdminWebhooks.provider_legend']()}</legend>
			<div class="grid gap-3 sm:grid-cols-3">
				{#each PROVIDERS as p (p)}
					{@const Icon = providerIcons[p]}
					<label
						class="flex cursor-pointer items-start gap-3 rounded-lg border-2 p-3 text-sm has-[:checked]:border-primary has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring"
					>
						<input
							type="radio"
							name="provider"
							class="mt-1 h-4 w-4 shrink-0 accent-primary"
							value={p}
							checked={values.provider === p}
							onchange={() => (values.provider = p)}
						/>
						<span class="space-y-0.5">
							<span class="flex items-center gap-1.5 font-bold">
								<Icon class="h-4 w-4" aria-hidden="true" />
								{providerLabel(p)}
							</span>
							<span class="block text-xs text-muted-foreground">{providerHelp(p)}</span>
						</span>
					</label>
				{/each}
			</div>
		</fieldset>
	{:else}
		<p class="text-sm">
			<span class="font-semibold">{m['orgAdminWebhooks.provider_legend']()}:</span>
			{providerLabel(values.provider)}
		</p>
	{/if}

	<div class="space-y-1.5">
		<Label for="webhook-name">
			{m['orgAdminWebhooks.name_label']()}
			<span aria-hidden="true" class="text-destructive">*</span>
		</Label>
		<Input
			id="webhook-name"
			bind:value={values.name}
			required
			maxlength={100}
			aria-invalid={fieldErrors.name?.length ? 'true' : undefined}
			aria-describedby={fieldErrors.name?.length ? 'webhook-name-error' : undefined}
		/>
		{#if fieldErrors.name?.length}
			<div id="webhook-name-error" class="text-xs font-medium text-destructive">
				{#each fieldErrors.name as issue, i (i)}<p>{issueMessage(issue)}</p>{/each}
			</div>
		{/if}
	</div>

	<fieldset class="space-y-4">
		<legend class="text-sm font-semibold">{m['orgAdminWebhooks.credentials_legend']()}</legend>
		{#if editing && initial?.target_hint}
			<p class="text-sm" data-testid="webhook-target-hint">
				{m['orgAdminWebhooks.current_target']({ hint: initial.target_hint })}
			</p>
		{/if}
		{#if values.provider === 'discord'}
			<DiscordCredentialsFields bind:values {editing} errors={fieldErrors} />
		{:else if values.provider === 'slack'}
			<SlackCredentialsFields bind:values {editing} errors={fieldErrors} />
		{:else}
			<PushoverCredentialsFields bind:values {editing} errors={fieldErrors} />
		{/if}
	</fieldset>

	<EventTypeChecklist
		available={eventTypes}
		bind:selected={values.eventTypes}
		issues={fieldErrors.event_types}
	/>

	<SummaryFields {mode} bind:values storedTimezone={initial?.timezone} errors={fieldErrors} />

	<AttendeeNamesField
		bind:values
		{terms}
		original={initial}
		issues={fieldErrors.include_attendee_names}
	/>

	<div class="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
		<Button type="button" variant="outline" href={cancelHref}>
			{m['orgAdminWebhooks.cancel']()}
		</Button>
		<Button type="submit" disabled={submitting}>
			{#if submitting}<Loader2 class="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />{/if}
			{editing ? m['orgAdminWebhooks.save']() : m['orgAdminWebhooks.create']()}
		</Button>
	</div>
</form>
