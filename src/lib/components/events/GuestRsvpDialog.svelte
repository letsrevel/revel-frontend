<script lang="ts">
	import { resolve } from '$app/paths';
	import { invalidateAll } from '$app/navigation';
	import { loginHrefFor, withReturnUrl } from '$lib/utils/safe-redirect';
	import * as m from '$lib/paraglide/messages.js';
	import {
		Dialog,
		DialogContent,
		DialogHeader,
		DialogTitle,
		DialogDescription,
		DialogFooter
	} from '$lib/components/ui/dialog';
	import { Button } from '$lib/components/ui/button';
	import { Input } from '$lib/components/ui/input';
	import { Label } from '$lib/components/ui/label';
	import NoteField from '$lib/components/common/NoteField.svelte';
	import { RSVP_NOTE_MAX_LENGTH } from '$lib/utils/rsvp-note';
	import PronounsField from '$lib/components/common/PronounsField.svelte';
	import { PRONOUNS_MAX_LENGTH } from '$lib/schemas/pronouns';
	import { RadioGroup, RadioGroupItem } from '$lib/components/ui/radio-group';
	import { Alert, AlertDescription } from '$lib/components/ui/alert';
	import { UserPlus, CheckCircle2, AlertCircle } from '@lucide/svelte';
	import { z } from 'zod';
	import { guestRsvpSchema, type GuestRsvpData } from '$lib/schemas/guestAttendance';
	import { eventpublicguestGuestRsvp } from '$lib/api';
	import { handleGuestAttendanceError } from '$lib/utils/guestAttendance';
	import { isCheckboxError, isGuestActionError } from '$lib/utils/api-error-detail';
	import { buildCheckboxAnswers, CheckboxRefusedError } from '$lib/utils/checkbox-answers';
	import { loadEventCheckboxes } from '$lib/utils/load-checkboxes';
	import type { CheckboxSchema } from '$lib/api/generated/types.gen';
	import CheckboxFormFields from '$lib/components/common/CheckboxFormFields.svelte';
	import { CheckboxFormState } from '$lib/components/common/checkbox-form.svelte';
	import { authStore } from '$lib/stores/auth.svelte';
	import Turnstile from '$lib/components/auth/Turnstile.svelte';
	import { GUEST_COMPATIBLE_STEPS } from './guest-cart-checkout-controller.svelte';

	interface Props {
		open: boolean;
		eventId: string;
		/** Invitation-link token id when the page was loaded with `?et=` — sent
		 * as `X-Event-Token` so the backend claims the link for the guest before
		 * eligibility checks run (backend #923). */
		eventToken?: string | null;
		/** Cloudflare Turnstile site key; null/omitted = bot protection off. */
		turnstileSiteKey?: string | null;
		/** Whether the event accepts an optional note with RSVPs. */
		acceptsNotes?: boolean;
		/** False: only "no" and "maybe", to change an earlier answer (#1597). */
		allowYes?: boolean;
		/** Event checkboxes, answered with a "yes" (#1610). */
		checkboxes?: CheckboxSchema[];
		/** The dialog loaded the boxes again: the page must use these. */
		onCheckboxesReloaded?: (boxes: CheckboxSchema[]) => void;
		onClose: () => void;
		onSuccess?: () => void;
		/** Where a guest answers the questionnaires of the event, when the page has one. */
		questionnaireHref?: string | null;
	}

	let {
		open = $bindable(),
		eventId,
		eventToken = null,
		turnstileSiteKey = null,
		acceptsNotes = false,
		allowYes = true,
		checkboxes = [],
		onCheckboxesReloaded,
		onClose,
		onSuccess,
		questionnaireHref = null
	}: Props = $props();

	// Form state
	function emptyForm(): GuestRsvpData {
		return { email: '', first_name: '', last_name: '', answer: allowYes ? 'yes' : 'no' };
	}
	let formData = $state<GuestRsvpData>(emptyForm());
	const answerOptions = $derived(
		allowYes ? (['yes', 'no', 'maybe'] as const) : (['no', 'maybe'] as const)
	);

	// Event checkboxes: only a "yes" answers them.
	let eventBoxes = $derived(checkboxes);
	const boxAnswers = new CheckboxFormState();
	const shownBoxes = $derived(formData.answer === 'yes' ? eventBoxes : []);

	// Optional note for the organizers (only when the event accepts notes)
	let note = $state('');

	// Optional pronouns of the guest, for each answer
	let pronouns = $state('');

	// Turnstile token (single-use) and widget handle; only used when a site key is configured
	let turnstileToken = $state('');
	let turnstile = $state<ReturnType<typeof Turnstile> | null>(null);
	const awaitingTurnstile = $derived(!!turnstileSiteKey && !turnstileToken);

	// UI state
	let isSubmitting = $state(false);
	let showSuccess = $state(false);
	let errorMessage = $state<string | null>(null);
	let requiresAccount = $state(false);
	let needsQuestionnaire = $state(false);

	// Validation errors (field-specific)
	let fieldErrors = $state<Partial<Record<keyof GuestRsvpData, string>>>({});

	// Close dialog if user becomes authenticated (e.g. token refresh after page load)
	$effect(() => {
		if (open && authStore.isAuthenticated) {
			open = false;
			onClose();
		}
	});

	// Reset state when dialog opens/closes
	$effect(() => {
		if (!open) {
			formData = emptyForm();
			note = '';
			pronouns = '';
			fieldErrors = {};
			errorMessage = null;
			showSuccess = false;
			requiresAccount = false;
			needsQuestionnaire = false;
			turnstileToken = '';
			boxAnswers.reset();
		}
	});

	// The event can stop taking a "yes" while the dialog is open. A sent answer stays:
	// the confirmation text describes it.
	$effect(() => {
		if (isSubmitting || showSuccess) return;
		if (!allowYes && formData.answer === 'yes') formData.answer = 'no';
	});

	// Validate individual field
	function validateField(field: keyof GuestRsvpData) {
		try {
			const fieldSchema = guestRsvpSchema.shape[field];
			fieldSchema.parse(formData[field]);
			fieldErrors[field] = '';
		} catch (error) {
			if (error instanceof z.ZodError && error.issues.length > 0) {
				fieldErrors[field] = error.issues[0].message;
			}
		}
	}

	// An empty field is reported at submit only. An error that appears on the blur
	// moves the form, and the click that caused the blur then misses its target.
	function handleBlur(field: 'email' | 'first_name' | 'last_name') {
		if (formData[field].trim()) validateField(field);
		else fieldErrors[field] = '';
	}

	// Validate entire form
	function validateForm(): boolean {
		fieldErrors = {};
		errorMessage = null;

		try {
			guestRsvpSchema.parse(formData);
			return true;
		} catch (error) {
			if (error instanceof z.ZodError) {
				error.issues.forEach((err) => {
					const field = err.path[0] as keyof GuestRsvpData;
					if (!fieldErrors[field]) {
						fieldErrors[field] = err.message;
					}
				});
			}
			return false;
		}
	}

	async function handleSubmit(e: SubmitEvent) {
		e.preventDefault();
		if (awaitingTurnstile || !validateForm()) return;
		// Before any request: a Turnstile token works only one time.
		const boxes = shownBoxes;
		if (boxAnswers.markMissing(boxes)) return;
		boxAnswers.notice = null;

		isSubmitting = true;
		errorMessage = null;
		// A fresh attempt (possibly with a corrected email) must not inherit the
		// previous refusal's account affordance — only this response decides it.
		requiresAccount = false;
		needsQuestionnaire = false;

		try {
			const response = await eventpublicguestGuestRsvp({
				path: { event_id: eventId, answer: formData.answer },
				...(eventToken ? { headers: { 'X-Event-Token': eventToken } } : {}),
				body: {
					email: formData.email,
					first_name: formData.first_name,
					last_name: formData.last_name,
					...(pronouns.trim() ? { pronouns: pronouns.trim() } : {}),
					...(turnstileSiteKey && turnstileToken ? { turnstile_token: turnstileToken } : {}),
					...(acceptsNotes && note.trim() ? { note: note.trim() } : {}),
					...(boxes.length > 0 ? { checkboxes: buildCheckboxAnswers(boxes, boxAnswers.ticks) } : {})
				}
			});

			// Check for API error (400, 422, etc.) - client doesn't throw on HTTP errors
			if (response.error) {
				// No widget because the site key couldn't be read at load time while the
				// backend still enforces the check: re-run load so the retry gets the key
				// (mirrors /register).
				if (response.response?.status === 400 && !turnstileSiteKey) void invalidateAll();
				// The runtime error payload can carry eligibility fields (next_step, reason)
				// that are not part of the declared ResponseMessage type, so narrow from unknown.
				const err: unknown = response.error;

				// First: the rules below read the text, and these refusals have one too.
				if (isCheckboxError(err)) {
					const refusal = new CheckboxRefusedError(err);
					if (!(await showCheckboxRefusal(refusal))) errorMessage = refusal.message;
					return;
				}

				// Machine-readable code first (backend #952, issue #912): the email
				// already belongs to a non-guest account. Keyed on `code`, never the
				// translated detail — the legacy text-matching in getLocalizedError
				// only ever worked when the backend answered in English. An unknown
				// code falls through and degrades to the verbatim detail below.
				if (isGuestActionError(err) && err.code === 'guest_account_exists') {
					requiresAccount = true;
					errorMessage = m['guest_attendance.account_exists']();
					return;
				}
				const nextStep =
					typeof err === 'object' && err !== null && 'next_step' in err ? err.next_step : undefined;
				const detail =
					typeof err === 'object' && err !== null && 'detail' in err ? err.detail : undefined;
				const reason =
					typeof err === 'object' && err !== null && 'reason' in err ? err.reason : undefined;

				// Check for eligibility response with next_step
				if (typeof nextStep === 'string' && !GUEST_COMPATIBLE_STEPS.has(nextStep)) {
					requiresAccount = true;
					needsQuestionnaire = nextStep === 'complete_questionnaire';
				}

				const errorDetail =
					(typeof detail === 'string' && detail) ||
					(typeof reason === 'string' && reason) ||
					m['guestRsvpDialog.failedToSubmit']();
				throw new Error(
					typeof errorDetail === 'string' ? errorDetail : m['guestRsvpDialog.failedToSubmit']()
				);
			}

			// Success - show confirmation message
			showSuccess = true;
			onSuccess?.();
		} catch (error) {
			errorMessage = handleGuestAttendanceError(error);
		} finally {
			isSubmitting = false;
			// Tokens are single-use: any outcome that keeps the dialog open needs a fresh one.
			if (!showSuccess) turnstile?.reset();
		}
	}

	function showCheckboxRefusal(error: CheckboxRefusedError): Promise<boolean> {
		return boxAnswers.refuse(error, {
			boxes: eventBoxes,
			load: async () => {
				const loaded = await loadEventCheckboxes({ eventId, eventToken, withTiers: false });
				return loaded.event;
			},
			adopt: (boxes) => {
				eventBoxes = boxes;
				onCheckboxesReloaded?.(boxes);
			}
		});
	}

	function handleKeydown(e: KeyboardEvent) {
		if (e.key === 'Enter' && !isSubmitting && !showSuccess) {
			e.preventDefault();
			// Create a synthetic submit event
			const form = (e.target as HTMLElement).closest('form');
			if (form) {
				form.requestSubmit();
			}
		}
	}

	// Get RSVP answer display text
	function getRsvpAnswerText(answer: 'yes' | 'no' | 'maybe'): string {
		switch (answer) {
			case 'yes':
				return m['guest_attendance.rsvp_yes']();
			case 'no':
				return m['guest_attendance.rsvp_no']();
			case 'maybe':
				return m['guest_attendance.rsvp_maybe']();
		}
	}

	// Split the translated "Already have an account? <a>Log in</a>" string around
	// its <a> markers so we can render a real anchor instead of {@html}-injecting
	// translator-editable content (latent XSS channel). Mirrors GuestTicketFooter.
	const orLoginParts = $derived.by(() => {
		const message = m['guest_attendance.or_login']();
		const match = message.match(/^(.*)<a>(.*)<\/a>(.*)$/s);
		if (!match) return { before: message, link: '', after: '' };
		return { before: match[1], link: match[2], after: match[3] };
	});

	// The login/register server actions read `returnUrl` (`safeReturnUrl`) —
	// the old `redirect` param was silently ignored and stranded the guest on
	// the dashboard after signing in (issue #912). The entered email prefills
	// the sign-in form (the account that refused the RSVP belongs to it).
	const loginHref = $derived(loginHrefFor(window.location, { email: formData.email }));
	// The subtle footer link must not prefill from a half-typed email field.
	const plainLoginHref = $derived(loginHrefFor(window.location));
	const registerHref = $derived(
		withReturnUrl(
			resolve('/(public)/register', {}),
			window.location.pathname + window.location.search
		)
	);
</script>

<Dialog bind:open>
	<DialogContent class="max-h-[90vh] overflow-y-auto sm:max-w-lg">
		<DialogHeader>
			<DialogTitle class="flex items-center gap-2 text-xl">
				<UserPlus class="h-5 w-5 text-primary" aria-hidden="true" />
				{allowYes ? m['guest_attendance.rsvp_title']() : m['errorPage.changeAnswer']()}
			</DialogTitle>
			<DialogDescription>
				{allowYes
					? m['guest_attendance.rsvp_description']()
					: m['guest_attendance.change_answer_description']()}
			</DialogDescription>
		</DialogHeader>

		{#if showSuccess}
			<!-- Success State -->
			<div class="space-y-4 py-6">
				<div class="flex flex-col items-center justify-center space-y-3 text-center">
					<div class="rounded-full bg-primary/10 p-3">
						<CheckCircle2 class="h-8 w-8 text-primary" aria-hidden="true" />
					</div>
					<div class="space-y-1">
						<!-- "No" and "maybe" may send no email, so the title must not promise one. -->
						<h3 class="text-lg font-semibold">
							{formData.answer === 'yes'
								? m['guest_attendance.rsvp_email_sent_title']()
								: m['guest_attendance.rsvp_answer_received_title']()}
						</h3>
						<p class="text-sm text-muted-foreground">
							{formData.answer === 'yes'
								? m['guest_attendance.rsvp_email_sent_body']({ email: formData.email })
								: m['guest_attendance.rsvp_answer_received_body']({ email: formData.email })}
						</p>
					</div>
				</div>
			</div>

			<DialogFooter>
				<Button onclick={onClose} class="w-full">
					{m['guest_attendance.common_close']()}
				</Button>
			</DialogFooter>
		{:else}
			<!-- Form State -->
			<form class="min-w-0" onsubmit={handleSubmit}>
				<div class="space-y-4 py-2">
					<!-- Email Field -->
					<div class="space-y-2">
						<Label for="guest-email">{m['guest_attendance.email_label']()}</Label>
						<Input
							id="guest-email"
							type="email"
							bind:value={formData.email}
							onkeydown={handleKeydown}
							onblur={() => handleBlur('email')}
							placeholder={m['guest_attendance.email_placeholder']()}
							disabled={isSubmitting}
							aria-invalid={fieldErrors.email ? 'true' : 'false'}
							aria-describedby={fieldErrors.email ? 'email-error' : 'email-hint'}
							autocomplete="email"
							required
						/>
						<!-- One line for both, so that an error does not move the form. -->
						<div class="min-h-5">
							{#if fieldErrors.email}
								<p id="email-error" class="text-sm text-destructive" role="alert">
									{fieldErrors.email}
								</p>
							{:else}
								<p id="email-hint" class="text-xs text-muted-foreground">
									{m['guest_attendance.email_hint']()}
								</p>
							{/if}
						</div>
					</div>

					<!-- First Name and Last Name (side by side on larger screens) -->
					<div class="grid gap-4 sm:grid-cols-2">
						<div class="space-y-2">
							<Label for="guest-first-name">{m['guest_attendance.first_name_label']()}</Label>
							<Input
								id="guest-first-name"
								type="text"
								bind:value={formData.first_name}
								onkeydown={handleKeydown}
								onblur={() => handleBlur('first_name')}
								placeholder={m['guest_attendance.first_name_placeholder']()}
								disabled={isSubmitting}
								aria-invalid={fieldErrors.first_name ? 'true' : 'false'}
								aria-describedby={fieldErrors.first_name ? 'first-name-error' : undefined}
								autocomplete="given-name"
								required
							/>
							{#if fieldErrors.first_name}
								<p id="first-name-error" class="text-sm text-destructive" role="alert">
									{fieldErrors.first_name}
								</p>
							{/if}
						</div>

						<div class="space-y-2">
							<Label for="guest-last-name">{m['guest_attendance.last_name_label']()}</Label>
							<Input
								id="guest-last-name"
								type="text"
								bind:value={formData.last_name}
								onkeydown={handleKeydown}
								onblur={() => handleBlur('last_name')}
								placeholder={m['guest_attendance.last_name_placeholder']()}
								disabled={isSubmitting}
								aria-invalid={fieldErrors.last_name ? 'true' : 'false'}
								aria-describedby={fieldErrors.last_name ? 'last-name-error' : undefined}
								autocomplete="family-name"
								required
							/>
							{#if fieldErrors.last_name}
								<p id="last-name-error" class="text-sm text-destructive" role="alert">
									{fieldErrors.last_name}
								</p>
							{/if}
						</div>
					</div>

					<PronounsField
						bind:value={pronouns}
						id="guest-pronouns"
						label={m['guest_attendance.pronouns_label']()}
						maxLength={PRONOUNS_MAX_LENGTH}
						disabled={isSubmitting}
					/>

					<!-- RSVP Answer -->
					<div class="space-y-3">
						<Label>{m['guest_attendance.rsvp_answer_label']()}</Label>
						<RadioGroup bind:value={formData.answer} disabled={isSubmitting} class="space-y-2">
							{#each answerOptions as option (option)}
								<div class="flex items-center space-x-2">
									<RadioGroupItem value={option} id="rsvp-{option}" />
									<Label
										for="rsvp-{option}"
										class="cursor-pointer text-base font-normal leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70"
									>
										{getRsvpAnswerText(option)}
									</Label>
								</div>
							{/each}
						</RadioGroup>
						{#if fieldErrors.answer}
							<p class="text-sm text-destructive" role="alert">
								{fieldErrors.answer}
							</p>
						{/if}
					</div>

					<!-- Event checkboxes, for a "yes" only -->
					{#if formData.answer === 'yes'}
						<CheckboxFormFields
							state={boxAnswers}
							legend={m['checkboxes.legendEvent']()}
							boxes={shownBoxes}
							disabled={isSubmitting}
						/>
					{/if}

					<!-- Optional note for the organizers -->
					{#if acceptsNotes}
						<NoteField
							bind:value={note}
							id="guest-rsvp-note"
							maxLength={RSVP_NOTE_MAX_LENGTH}
							rows={3}
							disabled={isSubmitting}
						/>
					{/if}

					{#if turnstileSiteKey}
						<Turnstile
							bind:this={turnstile}
							siteKey={turnstileSiteKey}
							bind:token={turnstileToken}
						/>
					{/if}

					<!-- Error Message -->
					{#if errorMessage}
						<Alert variant="destructive">
							<AlertCircle class="h-4 w-4" />
							<AlertDescription>
								{errorMessage}
								{#if needsQuestionnaire && questionnaireHref}
									<!-- eslint-disable svelte/no-navigation-without-resolve -- the href comes from resolve() -->
									<a
										href={questionnaireHref}
										class="mt-1 flex min-h-11 items-center font-bold underline underline-offset-4 hover:no-underline"
									>
										{m['guestQuestionnaire.cardCta']()}
									</a>
									<!-- eslint-enable svelte/no-navigation-without-resolve -->
								{/if}
								{#if requiresAccount}
									<p class="mt-2">
										<!-- eslint-disable svelte/no-navigation-without-resolve -- loginHrefFor()/withReturnUrl() wrap resolve(); they only append the query -->
										<a href={loginHref} class="font-medium underline hover:no-underline">
											{m['guestRsvpDialog.logIn']()}
										</a>
										<!-- eslint-enable svelte/no-navigation-without-resolve -->
										{m['guestRsvpDialog.or']()}
										<!-- eslint-disable svelte/no-navigation-without-resolve -- loginHrefFor()/withReturnUrl() wrap resolve(); they only append the query -->
										<a href={registerHref} class="font-medium underline hover:no-underline">
											{m['guestRsvpDialog.createAnAccount']()}
										</a>
										<!-- eslint-enable svelte/no-navigation-without-resolve -->
										{m['guestRsvpDialog.toContinue']()}
									</p>
								{/if}
							</AlertDescription>
						</Alert>
					{/if}
				</div>

				<DialogFooter class="gap-2 pt-4 sm:gap-0">
					<Button
						type="button"
						variant="outline"
						onclick={onClose}
						disabled={isSubmitting}
						class="flex-1 sm:flex-initial"
					>
						{m['guest_attendance.common_cancel']()}
					</Button>
					<Button
						type="submit"
						disabled={isSubmitting || awaitingTurnstile}
						class="flex-1 sm:flex-initial"
					>
						{#if isSubmitting}
							{m['guest_attendance.submitting']()}
						{:else}
							{m['guest_attendance.submit_rsvp']()}
						{/if}
					</Button>
				</DialogFooter>

				<!-- Subtle login link -->
				<div class="border-t pt-3 text-center text-xs text-muted-foreground">
					<p>
						{orLoginParts.before}{#if orLoginParts.link}<!-- eslint-disable svelte/no-navigation-without-resolve -- loginHref() wraps resolve(); it only appends the query --><a
								href={plainLoginHref}
								class="text-primary underline"
							>
								{orLoginParts.link}
							</a><!-- eslint-enable svelte/no-navigation-without-resolve -->{/if}{orLoginParts.after}
					</p>
				</div>
			</form>
		{/if}
	</DialogContent>
</Dialog>
