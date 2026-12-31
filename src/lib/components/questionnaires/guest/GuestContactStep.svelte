<script lang="ts">
	import * as m from '$lib/paraglide/messages.js';
	import { Alert, AlertDescription } from '$lib/components/ui/alert';
	import { Button } from '$lib/components/ui/button';
	import { AlertCircle, Loader2 } from '@lucide/svelte';
	import Turnstile from '$lib/components/auth/Turnstile.svelte';
	import GuestIdentityFields from '$lib/components/tickets/GuestIdentityFields.svelte';
	import { tick } from 'svelte';
	import type { GuestFlow, SendOutcome } from './guest-flow.svelte';

	interface Props {
		flow: GuestFlow;
		turnstileSiteKey: string | null;
		/** Where the login of an existing account leads. */
		accountLoginHref: string;
		onBack: () => void;
		onSend: () => Promise<SendOutcome>;
	}

	const { flow, turnstileSiteKey, accountLoginHref, onBack, onSend }: Props = $props();

	const ID_PREFIX = 'guest-questionnaire';
	const FIELD_IDS = { email: 'email', firstName: 'first-name', lastName: 'last-name' } as const;
	const ERROR_ID = `${ID_PREFIX}-contact-error`;
	const FIELD_ERRORS = {
		email: m['guest_attendance.validation_email'],
		firstName: m['guest_attendance.validation_first_name'],
		lastName: m['guest_attendance.validation_last_name']
	} as const;

	let problemBox = $state<HTMLDivElement | null>(null);

	let turnstile = $state<ReturnType<typeof Turnstile> | null>(null);
	// The card leaves under 300px for the normal widget on a small phone.
	const turnstileSize: 'normal' | 'compact' =
		typeof window !== 'undefined' && window.matchMedia?.('(max-width: 400px)').matches
			? 'compact'
			: 'normal';

	async function submit(event: SubmitEvent): Promise<void> {
		event.preventDefault();
		const outcome = await onSend();
		// A token works one time only.
		if (outcome === 'failed') {
			turnstile?.reset();
			// The focused button was disabled during the request, so the focus is lost.
			await tick();
			problemBox?.focus();
		}
		if (outcome === 'ignored' && flow.invalidField) {
			await tick();
			document.getElementById(`${ID_PREFIX}-${FIELD_IDS[flow.invalidField]}`)?.focus();
		}
	}
</script>

<!-- novalidate: the form reports a wrong field itself, in the language of the page. -->
<form novalidate onsubmit={submit} class="space-y-4">
	<div class="space-y-4 rounded-[1.5rem] border-2 border-border bg-card p-5 shadow-poster sm:p-8">
		<GuestIdentityFields
			identity={flow.identity}
			requireTicketNames={flow.requireNames}
			isProcessing={flow.sending}
			idPrefix={ID_PREFIX}
			invalidField={flow.invalidField}
			errorId={ERROR_ID}
		/>
		{#if turnstileSiteKey}
			<Turnstile
				bind:this={turnstile}
				siteKey={turnstileSiteKey}
				bind:token={flow.turnstileToken}
				size={turnstileSize}
			/>
		{/if}
	</div>

	{#if flow.allSkipped}
		<Alert variant="destructive" class="bg-card">
			<AlertCircle class="h-4 w-4" aria-hidden="true" />
			<AlertDescription>{m['guestQuestionnaire.answerAtLeastOne']()}</AlertDescription>
		</Alert>
	{/if}
	{#if flow.invalidField}
		<Alert variant="destructive" class="bg-card">
			<AlertCircle class="h-4 w-4" aria-hidden="true" />
			<AlertDescription id={ERROR_ID}>{FIELD_ERRORS[flow.invalidField]()}</AlertDescription>
		</Alert>
	{/if}
	{#if flow.problem}
		<div bind:this={problemBox} tabindex="-1">
			<Alert variant="destructive" class="bg-card">
				<AlertCircle class="h-4 w-4" aria-hidden="true" />
				<AlertDescription class="break-words">
					{#if flow.problem.kind === 'accountExists'}
						<p>{m['guestQuestionnaire.accountExists']()}</p>
						<!-- eslint-disable svelte/no-navigation-without-resolve -- built by loginHrefFor() -->
						<a
							href={accountLoginHref}
							class="inline-flex min-h-11 items-center font-bold underline underline-offset-4"
						>
							{m['guestQuestionnaire.logIn']()}
						</a>
						<!-- eslint-enable svelte/no-navigation-without-resolve -->
					{:else}
						{flow.problem.text}
					{/if}
				</AlertDescription>
			</Alert>
		</div>
	{/if}

	<div class="flex flex-col gap-3 sm:flex-row sm:justify-end">
		<Button
			type="button"
			variant="outline"
			size="lg"
			class="w-full bg-card sm:w-auto"
			disabled={flow.sending}
			onclick={onBack}
		>
			{m['guestQuestionnaire.back']()}
		</Button>
		<!-- Disabled without a bot check token only: there is no text to explain it. -->
		<Button
			type="submit"
			size="lg"
			class="w-full font-extrabold shadow-poster sm:w-auto"
			disabled={flow.sending || (!!turnstileSiteKey && !flow.turnstileToken)}
		>
			{#if flow.sending}
				<Loader2 class="animate-spin" aria-hidden="true" />
				{m['guestQuestionnaire.sending']()}
			{:else}
				{m['guestQuestionnaire.send']()}
			{/if}
		</Button>
	</div>
</form>
