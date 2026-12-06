<script lang="ts" module>
	/** The failed `start` action data. Never carries a password or a code. */
	export interface StartFormState {
		errors?: Record<string, string>;
		error?: string;
		field?: string;
		values?: {
			recipient_email?: string;
			recipient_email_confirm?: string;
			previous_owner_role?: string;
		};
	}
</script>

<script lang="ts">
	import * as m from '$lib/paraglide/messages.js';
	import { enhance } from '$app/forms';
	import { Button } from '$lib/components/ui/button';
	import { Input } from '$lib/components/ui/input';
	import { Label } from '$lib/components/ui/label';
	import { RadioGroup, RadioGroupItem } from '$lib/components/ui/radio-group';
	import SectionHeader from '$lib/components/common/SectionHeader.svelte';

	interface Props {
		totpActive: boolean;
		form: StartFormState | null;
	}

	const { totpActive, form }: Props = $props();

	const uid = $props.id();

	// Seeded once from the failed submission; the user keeps typing from there.
	// svelte-ignore state_referenced_locally
	let recipientEmail = $state(form?.values?.recipient_email ?? '');
	// svelte-ignore state_referenced_locally
	let recipientEmailConfirm = $state(form?.values?.recipient_email_confirm ?? '');
	// "Stay as staff" is the default: it is the reversible choice (an owner who leaves
	// cannot get back in without the new owner). It still shows as a visible choice.
	// svelte-ignore state_referenced_locally
	let role = $state(form?.values?.previous_owner_role === 'leave' ? 'leave' : 'stay_staff');
	let password = $state('');
	let otp = $state('');
	let acknowledged = $state(false);
	let submitting = $state(false);
	// Once an OTP refusal was shown, the field stays until the form unmounts.
	let otpRefused = $state(false);
	$effect(() => {
		if (form?.field === 'otp') otpRefused = true;
	});

	// An API refusal that belongs to one input shows under it; the rest show in the summary.
	const fieldErrors = $derived.by(() => {
		const errors: Record<string, string> = { ...form?.errors };
		if (form?.error && form.field) errors[form.field] = form.error;
		return errors;
	});
	const summaryError = $derived(form?.error && !form.field ? form.error : null);

	function describedBy(field: string, ...extra: string[]): string | undefined {
		const ids = [...extra];
		if (fieldErrors[field]) ids.push(`${uid}-${field}-error`);
		return ids.length > 0 ? ids.join(' ') : undefined;
	}
</script>

<form
	method="POST"
	action="?/start"
	class="space-y-5"
	novalidate
	use:enhance={() => {
		submitting = true;
		return async ({ result, update }) => {
			// Never keep a secret in the page after an answer, success or not.
			password = '';
			otp = '';
			submitting = false;
			// Reset BEFORE update(): on success the reloaded data has an open transfer and
			// this form unmounts, so writing its (bound) state afterwards would touch
			// destroyed inputs.
			if (result.type === 'success') {
				recipientEmail = '';
				recipientEmailConfirm = '';
				role = 'stay_staff';
				acknowledged = false;
			}
			await update({ reset: false });
		};
	}}
>
	<SectionHeader title={m['ownershipTransfer.owner.form.heading']()} level={2} />

	{#if summaryError}
		<div
			role="alert"
			class="rounded-md border border-destructive/50 p-3 text-sm text-destructive"
			data-testid="transfer-form-error"
		>
			{summaryError}
		</div>
	{/if}

	<div class="space-y-1.5">
		<Label for="{uid}-recipient_email">{m['ownershipTransfer.owner.form.recipientEmail']()}</Label>
		<Input
			id="{uid}-recipient_email"
			name="recipient_email"
			type="email"
			autocomplete="off"
			required
			bind:value={recipientEmail}
			aria-invalid={fieldErrors.recipient_email ? 'true' : undefined}
			aria-describedby={describedBy('recipient_email', `${uid}-recipient_email-help`)}
		/>
		<p id="{uid}-recipient_email-help" class="text-sm text-muted-foreground">
			{m['ownershipTransfer.owner.form.recipientEmailHelp']()}
		</p>
		{#if fieldErrors.recipient_email}
			<p id="{uid}-recipient_email-error" role="alert" class="text-sm text-destructive">
				{fieldErrors.recipient_email}
			</p>
		{/if}
	</div>

	<div class="space-y-1.5">
		<Label for="{uid}-recipient_email_confirm">
			{m['ownershipTransfer.owner.form.recipientEmailConfirm']()}
		</Label>
		<Input
			id="{uid}-recipient_email_confirm"
			name="recipient_email_confirm"
			type="email"
			autocomplete="off"
			required
			bind:value={recipientEmailConfirm}
			aria-invalid={fieldErrors.recipient_email_confirm ? 'true' : undefined}
			aria-describedby={describedBy('recipient_email_confirm')}
		/>
		{#if fieldErrors.recipient_email_confirm}
			<p id="{uid}-recipient_email_confirm-error" role="alert" class="text-sm text-destructive">
				{fieldErrors.recipient_email_confirm}
			</p>
		{/if}
	</div>

	<fieldset class="space-y-2">
		<legend id="{uid}-role-legend" class="text-sm font-medium">
			{m['ownershipTransfer.owner.form.roleLegend']()}
		</legend>
		<RadioGroup bind:value={role} aria-labelledby="{uid}-role-legend" disabled={submitting}>
			<div class="flex items-start gap-2">
				<RadioGroupItem
					value="stay_staff"
					id="{uid}-role-stay"
					aria-describedby="{uid}-role-stay-help"
				/>
				<div>
					<Label for="{uid}-role-stay">{m['ownershipTransfer.owner.form.roleStay']()}</Label>
					<p id="{uid}-role-stay-help" class="text-sm text-muted-foreground">
						{m['ownershipTransfer.owner.form.roleStayHelp']()}
					</p>
				</div>
			</div>
			<div class="flex items-start gap-2">
				<RadioGroupItem
					value="leave"
					id="{uid}-role-leave"
					aria-describedby="{uid}-role-leave-help"
				/>
				<div>
					<Label for="{uid}-role-leave">{m['ownershipTransfer.owner.form.roleLeave']()}</Label>
					<p id="{uid}-role-leave-help" class="text-sm text-muted-foreground">
						{m['ownershipTransfer.owner.form.roleLeaveHelp']()}
					</p>
				</div>
			</div>
		</RadioGroup>
		<input type="hidden" name="previous_owner_role" value={role} />
		{#if fieldErrors.previous_owner_role}
			<p role="alert" class="text-sm text-destructive">{fieldErrors.previous_owner_role}</p>
		{/if}
	</fieldset>

	<div class="space-y-1.5">
		<Label for="{uid}-password">{m['ownershipTransfer.owner.form.password']()}</Label>
		<Input
			id="{uid}-password"
			name="password"
			type="password"
			autocomplete="current-password"
			required
			bind:value={password}
			aria-invalid={fieldErrors.password ? 'true' : undefined}
			aria-describedby={describedBy('password', `${uid}-password-help`)}
		/>
		<p id="{uid}-password-help" class="text-sm text-muted-foreground">
			{m['ownershipTransfer.owner.form.passwordHelp']()}
		</p>
		{#if fieldErrors.password}
			<p id="{uid}-password-error" role="alert" class="text-sm text-destructive">
				{fieldErrors.password}
			</p>
		{/if}
	</div>

	{#if totpActive || otpRefused || form?.field === 'otp'}
		<div class="space-y-1.5">
			<Label for="{uid}-otp">{m['ownershipTransfer.owner.form.otp']()}</Label>
			<Input
				id="{uid}-otp"
				name="otp"
				type="text"
				inputmode="numeric"
				autocomplete="one-time-code"
				maxlength={6}
				required
				bind:value={otp}
				aria-invalid={fieldErrors.otp ? 'true' : undefined}
				aria-describedby={describedBy('otp', `${uid}-otp-help`)}
			/>
			<p id="{uid}-otp-help" class="text-sm text-muted-foreground">
				{m['ownershipTransfer.owner.form.otpHelp']()}
			</p>
			{#if fieldErrors.otp}
				<p id="{uid}-otp-error" role="alert" class="text-sm text-destructive">
					{fieldErrors.otp}
				</p>
			{/if}
		</div>
	{/if}

	<div class="space-y-1.5 rounded-md border border-border bg-muted/40 p-4">
		<div class="flex items-start gap-3">
			<!-- Native checkbox, same as the offer page: the shared Checkbox renders round
			     under the Bubble radius. -->
			<input
				type="checkbox"
				id="{uid}-acknowledge"
				name="acknowledge"
				value="true"
				bind:checked={acknowledged}
				aria-invalid={fieldErrors.acknowledge ? 'true' : undefined}
				aria-describedby={describedBy('acknowledge')}
				class="mt-0.5 h-4 w-4 shrink-0 accent-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
			/>
			<Label for="{uid}-acknowledge" class="space-y-2 font-normal leading-normal">
				<span class="block">{m['ownershipTransfer.legal.ownerStripe']()}</span>
				<span class="block font-medium">{m['ownershipTransfer.owner.form.acknowledgeLine']()}</span>
			</Label>
		</div>
		{#if fieldErrors.acknowledge}
			<p id="{uid}-acknowledge-error" role="alert" class="text-sm text-destructive">
				{fieldErrors.acknowledge}
			</p>
		{/if}
	</div>

	<Button type="submit" disabled={submitting} class="w-full sm:w-auto">
		{submitting
			? m['ownershipTransfer.owner.form.submitting']()
			: m['ownershipTransfer.owner.form.submit']()}
	</Button>
</form>
