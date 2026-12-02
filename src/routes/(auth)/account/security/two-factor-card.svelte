<script lang="ts">
	import * as m from '$lib/paraglide/messages.js';
	import { onDestroy, tick } from 'svelte';
	import { enhance, applyAction } from '$app/forms';
	import { invalidate } from '$app/navigation';
	import { Shield, CheckCircle, XCircle, AlertCircle, Copy, Check } from '@lucide/svelte';
	import { toast } from 'svelte-sonner';
	import QRCode from 'qrcode';
	import TwoFactorInput from '$lib/components/forms/TwoFactorInput.svelte';
	import SectionHeader from '$lib/components/common/SectionHeader.svelte';
	import StatusBadge from '$lib/components/common/StatusBadge.svelte';
	import type { ActionData } from './$types';

	interface Props {
		totpActive: boolean;
		form: ActionData;
	}

	const { totpActive, form }: Props = $props();

	// State management
	let isEnabling = $state(false);
	let showSetupFlow = $state(false);
	let showDisableFlow = $state(false);
	let qrCodeDataUrl = $state<string>('');
	let otpCode = $state('');
	let password = $state('');
	let isSubmitting = $state(false);
	let manualEntryCopied = $state(false);

	type OtpErrors = { form?: string; code?: string; password?: string };

	/** Extract string `errors.*` from an action failure payload. */
	function actionErrors(payload: unknown): OtpErrors {
		const out: OtpErrors = {};
		if (typeof payload !== 'object' || payload === null || !('errors' in payload)) return out;
		const errors = payload.errors;
		if (typeof errors === 'object' && errors !== null) {
			if ('form' in errors && typeof errors.form === 'string') out.form = errors.form;
			if ('code' in errors && typeof errors.code === 'string') out.code = errors.code;
			if ('password' in errors && typeof errors.password === 'string')
				out.password = errors.password;
		}
		return out;
	}

	// The email-change action shares the page's `form`; its errors are not ours.
	const ours = $derived(form != null && !('emailChange' in form));

	// Setup data arrives once, with the `setup` action. A failed `verify` replaces
	// `form` with a payload that does not carry it, so it is kept here instead of
	// being derived from `form` (otherwise the enable UI collapses to its loading
	// placeholder and the error/lock state is never visible).
	let provisioningUri = $state<string | undefined>(undefined);
	const setupSuccess = $derived(form?.verified);
	const disableSuccess = $derived(form?.disabled);

	// A lock engaged by the backend: `code` = the TOTP failure lock, `password` =
	// the wrong-password lock. Its field stays off until Retry-After elapses or
	// the user cancels/reopens the flow.
	let lockField = $state<'code' | 'password' | null>(null);
	// The lock ran out on the timer: its "try again in N minutes" text is stale.
	// Any newer server answer (a new `form`) shows its own message again.
	let lockExpired = $state(false);
	// The lock's own message, kept apart from `errors`: a later email-change
	// result replaces the shared `form` (so `errors` empties) while the field
	// stays off, and the reason for that must stay visible.
	let lockMessage = $state('');
	let lockTimer: ReturnType<typeof setTimeout> | undefined;

	function clearLock() {
		if (lockTimer !== undefined) clearTimeout(lockTimer);
		lockTimer = undefined;
		lockField = null;
		lockMessage = '';
	}

	// The lock ran out, or the user dismissed it (cancel or reopen of a flow):
	// lift it AND hide its now-stale "try again in N minutes" text.
	function dismissLock() {
		clearLock();
		lockExpired = true;
	}

	onDestroy(() => {
		if (lockTimer !== undefined) clearTimeout(lockTimer);
	});

	$effect(() => {
		void form;
		lockExpired = false;
	});

	$effect(() => {
		if (form?.provisioningUri) {
			provisioningUri = form.provisioningUri;
			showSetupFlow = true;
		}
	});

	// Engage the lock from a failure payload and re-enable entry once the
	// server-provided Retry-After has elapsed.
	$effect(() => {
		if (!form) return;
		const field =
			'totpLocked' in form && form.totpLocked === true
				? 'code'
				: 'passwordLocked' in form && form.passwordLocked === true
					? 'password'
					: null;
		if (field === null) return;
		clearLock();
		lockField = field;
		const lockErrors = actionErrors(form);
		lockMessage = (field === 'code' ? lockErrors.code : lockErrors.password) ?? '';
		const seconds =
			'retryAfterSeconds' in form && typeof form.retryAfterSeconds === 'number'
				? form.retryAfterSeconds
				: null;
		if (seconds !== null) {
			lockTimer = setTimeout(dismissLock, seconds * 1000);
		}
		// The submit button (focused) just became disabled and the input is off
		// too: land focus on the status message so it is read and keyboard users
		// keep their place.
		const id = field === 'code' ? 'totp-code-error' : 'totp-password-error';
		void tick().then(() => document.getElementById(id)?.focus());
	});

	const locked = $derived(lockField !== null);
	const errors = $derived(ours ? actionErrors(form) : {});
	// What each field shows: the held lock message while its lock is active,
	// otherwise the latest action error. Nothing once the lock text went stale.
	const codeMessage = $derived(
		lockExpired ? undefined : lockField === 'code' && lockMessage ? lockMessage : errors.code
	);
	const passwordMessage = $derived(
		lockExpired
			? undefined
			: lockField === 'password' && lockMessage
				? lockMessage
				: errors.password
	);

	// Extract manual entry code from provisioning URI
	const manualEntryCode = $derived.by(() => {
		if (!provisioningUri) return '';
		const match = provisioningUri.match(/secret=([A-Z0-9]+)/);
		return match ? match[1] : '';
	});

	// Generate QR code when provisioning URI is available
	$effect(() => {
		if (provisioningUri && !qrCodeDataUrl) {
			QRCode.toDataURL(provisioningUri, { width: 256, margin: 2 })
				.then((url) => {
					qrCodeDataUrl = url;
				})
				.catch((err) => {
					console.error('Failed to generate QR code:', err);
					toast.error(m['accountSecurityPage.toast_qrCodeError']());
				});
		}
	});

	// Handle successful setup/disable
	$effect(() => {
		if (setupSuccess) {
			toast.success(form?.message || m['accountSecurityPage.toast_2faEnabled']());
			showSetupFlow = false;
			provisioningUri = undefined;
			qrCodeDataUrl = '';
			otpCode = '';
			password = '';
			clearLock();
			// Invalidate to refresh user data and show updated status
			invalidate('app:user');
		}
	});

	$effect(() => {
		if (disableSuccess) {
			toast.success(form?.message || m['accountSecurityPage.toast_2faDisabled']());
			showDisableFlow = false;
			otpCode = '';
			password = '';
			clearLock();
			// Invalidate to refresh user data
			invalidate('app:user');
		}
	});

	// Copy manual entry code to clipboard
	async function copyManualCode() {
		const code = manualEntryCode;
		if (!code) return;

		try {
			await navigator.clipboard.writeText(code);
			manualEntryCopied = true;
			toast.success(m['accountSecurityPage.toast_codeCopied']());
			setTimeout(() => {
				manualEntryCopied = false;
			}, 2000);
		} catch {
			toast.error(m['accountSecurityPage.toast_copyFailed']());
		}
	}

	// Cancel setup flow
	function cancelSetup() {
		showSetupFlow = false;
		provisioningUri = undefined;
		qrCodeDataUrl = '';
		otpCode = '';
		password = '';
		isEnabling = false;
		dismissLock();
	}

	// Cancel disable flow
	function cancelDisable() {
		showDisableFlow = false;
		otpCode = '';
		password = '';
		dismissLock();
	}

	const inputClass =
		'flex h-10 w-full max-w-sm rounded-md border border-input bg-background px-3 py-2 text-sm transition-colors placeholder:text-muted-foreground focus:border-ring focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50';
</script>

{#snippet credentialFields(idPrefix: string)}
	<div class="mt-4">
		<TwoFactorInput
			bind:value={otpCode}
			disabled={lockField === 'code'}
			invalid={!!codeMessage}
			describedBy={codeMessage ? 'totp-code-error' : undefined}
		/>
		{#if codeMessage}
			<p
				id="totp-code-error"
				tabindex="-1"
				role={lockField === 'code' ? 'status' : 'alert'}
				class="mt-2 text-sm text-destructive"
			>
				{codeMessage}
			</p>
		{/if}
	</div>

	<div class="mt-4">
		<label for="{idPrefix}-password" class="block text-sm font-medium">
			{m['totpLock.passwordLabel']()}
		</label>
		<input
			id="{idPrefix}-password"
			name="password"
			type="password"
			autocomplete="current-password"
			required
			bind:value={password}
			disabled={lockField === 'password'}
			aria-invalid={!!passwordMessage}
			aria-describedby={passwordMessage ? 'totp-password-error' : `${idPrefix}-password-hint`}
			class="{inputClass} mt-1"
		/>
		<p id="{idPrefix}-password-hint" class="mt-1 text-xs text-muted-foreground">
			{m['totpLock.passwordHint']()}
		</p>
		{#if passwordMessage}
			<p
				id="totp-password-error"
				tabindex="-1"
				role={lockField === 'password' ? 'status' : 'alert'}
				class="mt-2 text-sm text-destructive"
			>
				{passwordMessage}
			</p>
		{/if}
	</div>
{/snippet}

<!-- 2FA Section -->
<div class="rounded-lg border bg-card p-6">
	<div class="flex items-start gap-4">
		<div class="flex h-12 w-12 items-center justify-center rounded-full bg-primary/10 text-primary">
			<Shield class="h-6 w-6" aria-hidden="true" />
		</div>

		<div class="flex-1">
			<SectionHeader title={m['accountSecurityPage.twoFactorAuth']()} class="flex-1">
				{#snippet actions()}
					{#if totpActive}
						<StatusBadge
							tone="success"
							icon={CheckCircle}
							label={m['accountSecurityPage.statusEnabled']()}
						/>
					{:else}
						<StatusBadge
							tone="neutral"
							icon={XCircle}
							label={m['accountSecurityPage.statusDisabled']()}
						/>
					{/if}
				{/snippet}
			</SectionHeader>
			<p class="mt-1 text-sm text-muted-foreground">
				{m['accountSecurityPage.twoFactorDescription']()}
			</p>

			{#if errors.form}
				<p id="totp-form-error" role="alert" class="mt-3 text-sm text-destructive">
					{errors.form}
				</p>
			{/if}

			<!-- Enable/Disable Button (when not in a flow) -->
			{#if !showSetupFlow && !showDisableFlow}
				<div class="mt-6">
					{#if totpActive}
						<button
							type="button"
							class="rounded-md border border-destructive bg-destructive/10 px-4 py-2 text-sm font-medium text-destructive transition-colors hover:bg-destructive/20 focus:outline-none focus:ring-2 focus:ring-destructive focus:ring-offset-2"
							onclick={() => {
								dismissLock();
								otpCode = '';
								password = '';
								showDisableFlow = true;
							}}
						>
							{m['accountSecurityPage.disable2FA']()}
						</button>
					{:else if !provisioningUri}
						<!-- Every call to the setup route rotates the secret: only the last
						     QR works. So no second call while a request is in flight or a QR
						     is already shown. -->
						<form
							method="POST"
							action="?/setup"
							use:enhance={({ cancel }) => {
								if (isEnabling || provisioningUri) {
									cancel();
									return;
								}
								isEnabling = true;
								return async ({ result }) => {
									isEnabling = false;
									if (result.type === 'success') {
										clearLock();
										otpCode = '';
										password = '';
										// Apply action to update form prop
										await applyAction(result);
										showSetupFlow = true;
									} else if (result.type === 'failure' && result.data) {
										await applyAction(result);
										const e = actionErrors(result.data);
										toast.error(e.form || m['accountSecurityPage.toast_setupFailed']());
									} else if (result.type === 'error') {
										toast.error(m['accountSecurityPage.toast_setupFailed']());
									}
								};
							}}
						>
							<button
								type="submit"
								disabled={isEnabling}
								class="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90 focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 disabled:opacity-50"
							>
								{isEnabling
									? m['accountSecurityPage.loading']()
									: m['accountSecurityPage.enable2FA']()}
							</button>
						</form>
					{/if}
				</div>
			{/if}

			<!-- Setup Flow -->
			{#if showSetupFlow}
				<div class="mt-6 rounded-lg border bg-muted/50 p-6">
					<h3 class="font-bold">{m['accountSecurityPage.setupTitle']()}</h3>

					{#if provisioningUri}
						<!-- Step 1: Scan QR Code -->
						<div class="mt-4">
							<p class="text-sm text-muted-foreground">
								<span class="font-medium">{m['accountSecurityPage.step1']()}</span>
								{m['accountSecurityPage.step1Description']()}
							</p>

							{#if qrCodeDataUrl}
								<div class="mt-4 flex justify-center">
									<img
										src={qrCodeDataUrl}
										alt={m['accountSecurityPage.qrCodeAlt']()}
										class="rounded-lg"
									/>
								</div>
							{:else}
								<div class="mt-4 flex justify-center">
									<div class="flex h-64 w-64 items-center justify-center rounded-lg bg-muted">
										<p class="text-sm text-muted-foreground">
											{m['accountSecurityPage.generatingQR']()}
										</p>
									</div>
								</div>
							{/if}

							<!-- Manual Entry Option -->
							{#if manualEntryCode}
								<details class="mt-4">
									<summary class="cursor-pointer text-sm font-medium text-primary">
										{m['accountSecurityPage.cantScan']()}
									</summary>
									<div class="mt-2 rounded-md bg-background p-3">
										<p class="text-xs text-muted-foreground">
											{m['accountSecurityPage.enterCodeManually']()}
										</p>
										<div class="mt-2 flex items-center gap-2">
											<code class="flex-1 rounded bg-muted px-3 py-2 font-mono text-sm">
												{manualEntryCode}
											</code>
											<button
												type="button"
												onclick={copyManualCode}
												class="rounded-md p-2 hover:bg-muted focus:outline-none focus:ring-2 focus:ring-ring"
												aria-label={m['accountSecurityPage.copyCodeLabel']()}
											>
												{#if manualEntryCopied}
													<Check class="h-4 w-4 text-success" aria-hidden="true" />
												{:else}
													<Copy class="h-4 w-4" aria-hidden="true" />
												{/if}
											</button>
										</div>
									</div>
								</details>
							{/if}
						</div>

						<!-- Step 2: Verify Code -->
						<div class="mt-6">
							<p class="text-sm text-muted-foreground">
								<span class="font-medium">{m['accountSecurityPage.step2']()}</span>
								{m['accountSecurityPage.step2Description']()}
							</p>

							<form
								method="POST"
								action="?/verify"
								use:enhance={() => {
									isSubmitting = true;
									return async ({ result }) => {
										isSubmitting = false;
										await applyAction(result);
										if (result.type === 'failure' && result.data) {
											const e = actionErrors(result.data);
											toast.error(
												e.code ||
													e.password ||
													e.form ||
													m['accountSecurityPage.toast_verifyFailed']()
											);
										}
									};
								}}
							>
								{@render credentialFields('enable')}

								<div class="mt-6 flex gap-3">
									<button
										type="submit"
										disabled={otpCode.length !== 6 ||
											password.length === 0 ||
											isSubmitting ||
											locked}
										class="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90 focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 disabled:opacity-50"
									>
										{isSubmitting
											? m['accountSecurityPage.verifying']()
											: m['accountSecurityPage.verifyButton']()}
									</button>
									<button
										type="button"
										onclick={cancelSetup}
										class="rounded-md border px-4 py-2 text-sm font-medium transition-colors hover:bg-accent focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2"
									>
										{m['accountSecurityPage.cancel']()}
									</button>
								</div>
							</form>
						</div>
					{:else}
						<!-- Loading provisioning URI -->
						<div class="mt-4 flex justify-center">
							<div class="flex h-64 w-64 items-center justify-center rounded-lg bg-muted">
								<p class="text-sm text-muted-foreground">
									{m['accountSecurityPage.loadingSetupData']()}
								</p>
							</div>
						</div>
					{/if}
				</div>
			{/if}

			<!-- Disable Flow -->
			{#if showDisableFlow}
				<div class="mt-6 rounded-lg border border-destructive/50 bg-destructive/5 p-6">
					<div class="flex gap-3">
						<AlertCircle class="h-5 w-5 text-destructive" aria-hidden="true" />
						<div class="flex-1">
							<h3 class="font-bold text-destructive">
								{m['accountSecurityPage.disableTitle']()}
							</h3>
							<p class="mt-2 text-sm text-muted-foreground">
								{m['accountSecurityPage.disableDescription']()}
							</p>

							<form
								method="POST"
								action="?/disable"
								use:enhance={() => {
									isSubmitting = true;
									return async ({ result }) => {
										isSubmitting = false;
										await applyAction(result);
										if (result.type === 'failure' && result.data) {
											const e = actionErrors(result.data);
											toast.error(
												e.code ||
													e.password ||
													e.form ||
													m['accountSecurityPage.toast_disableFailed']()
											);
										}
									};
								}}
							>
								{@render credentialFields('disable')}

								<div class="mt-6 flex gap-3">
									<button
										type="submit"
										disabled={otpCode.length !== 6 ||
											password.length === 0 ||
											isSubmitting ||
											locked}
										class="rounded-md bg-destructive px-4 py-2 text-sm font-medium text-destructive-foreground transition-colors hover:bg-destructive/90 focus:outline-none focus:ring-2 focus:ring-destructive focus:ring-offset-2 disabled:opacity-50"
									>
										{isSubmitting
											? m['accountSecurityPage.disabling']()
											: m['accountSecurityPage.disableButton']()}
									</button>
									<button
										type="button"
										onclick={cancelDisable}
										class="rounded-md border px-4 py-2 text-sm font-medium transition-colors hover:bg-accent focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2"
									>
										{m['accountSecurityPage.cancel']()}
									</button>
								</div>
							</form>
						</div>
					</div>
				</div>
			{/if}
		</div>
	</div>
</div>
