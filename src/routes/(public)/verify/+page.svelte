<script lang="ts">
	import { resolve } from '$app/paths';
	import * as m from '$lib/paraglide/messages.js';
	import type { ActionData, PageData } from './$types';
	import { loginHref } from '$lib/utils/safe-redirect';
	import OtpChallengeStep from '$lib/components/auth/OtpChallengeStep.svelte';
	import { CheckCircle, XCircle } from '@lucide/svelte';
	import { SeoHead } from '$lib/seo';
	import AuthBandLayout from '$lib/components/auth/AuthBandLayout.svelte';

	interface Props {
		data: PageData;
		form: ActionData;
	}

	const { data, form }: Props = $props();

	const otpRestart = $derived(form !== null && 'otpRestart' in form && form.otpRestart === true);
	// A finished challenge (custom-domain return target): the temp token is spent,
	// so the load's challenge must not come back.
	const finished = $derived(form !== null && form.success === true && 'returnTo' in form);
	// The challenge comes from the load, or from a failed attempt that kept the step.
	const otp = $derived(
		otpRestart || finished
			? null
			: ((form && 'otp' in form && form.otp ? form.otp : null) ?? ('otp' in data ? data.otp : null))
	);
	const returnTo = $derived(
		(form && 'returnTo' in form && form.returnTo) || ('returnTo' in data ? data.returnTo : null)
	);
	const returnUrl = $derived(
		(form && 'returnUrl' in form ? form.returnUrl : null) ??
			('returnUrl' in data ? data.returnUrl : '') ??
			''
	);
	const returnHost = $derived(
		(form && 'returnHost' in form ? form.returnHost : null) ??
			('returnHost' in data ? data.returnHost : '') ??
			''
	);
	const codeError = $derived(
		form && 'errors' in form && form.errors ? (form.errors.code ?? null) : null
	);
</script>

<SeoHead config={data.seo} />

<!-- Colour-block band + floating action card (uplift). The status chip moves
     INTO the band above the title — same recipe as before (EmptyState's
     poster-tinted tilted chip), still aria-hidden ornament. Failure has no
     "danger" tone in the poster palette; "warning" (amber/ink, audited pair)
     stays the closest honest match for an expired/invalid link, short of the
     full destructive framing reserved for confirm-deletion. The h1 and body
     copy are unchanged keys, now carried by the band. -->
{#snippet statusChip()}
	<span
		aria-hidden="true"
		class="flex h-16 w-16 -rotate-2 items-center justify-center rounded-2xl shadow-poster {data.success
			? 'bg-success text-success-foreground'
			: 'bg-poster-amber text-poster-ink'}"
	>
		{#if data.success}
			<CheckCircle class="h-8 w-8" />
		{:else}
			<XCircle class="h-8 w-8" />
		{/if}
	</span>
{/snippet}

<AuthBandLayout
	width="lg"
	chip={statusChip}
	title={data.success ? m['verifyPage.emailVerified']() : m['verifyPage.verificationFailed']()}
	subtitle={data.success
		? otpRestart
			? m['otpChallenge.verifyRestart']()
			: otp
				? m['otpChallenge.verifyIntro']()
				: returnTo
					? m['verifyPage.successContinue']({ name: returnTo.name })
					: m['verifyPage.successRedirect']()
		: `${data.error || m['verifyPage.couldNotVerify']()} ${m['verifyPage.linkExpiredOrInvalid']()}`}
>
	{#if otp}
		<OtpChallengeStep
			action="?/otp"
			hidden={{ tempToken: otp.tempToken, returnUrl, returnHost }}
			error={codeError}
		/>
	{:else if otpRestart}
		<div class="rounded-lg border-2 border-border bg-card p-6 shadow-poster">
			<div class="flex justify-center">
				<!-- eslint-disable svelte/no-navigation-without-resolve -- loginHref() wraps resolve(); it only appends the query -->
				<a
					href={loginHref(returnUrl)}
					class="inline-flex h-10 w-full items-center justify-center rounded-md bg-primary px-6 py-2 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90 focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 sm:w-auto"
				>
					{m['otpChallenge.signInCta']()}
				</a>
				<!-- eslint-enable svelte/no-navigation-without-resolve -->
			</div>
		</div>
	{:else if data.success && returnTo}
		<div class="rounded-lg border-2 border-border bg-card p-6 shadow-poster">
			<div class="flex justify-center">
				<!-- eslint-disable svelte/no-navigation-without-resolve -- validated custom-domain origin (#1070) -->
				<a
					href="{returnTo.origin}/login"
					rel="noreferrer"
					class="inline-flex h-10 w-full items-center justify-center rounded-md bg-primary px-6 py-2 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90 focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 sm:w-auto"
				>
					{m['tenantReturn.continueTo']({ name: returnTo.name })}
				</a>
				<!-- eslint-enable svelte/no-navigation-without-resolve -->
			</div>
		</div>
	{/if}
	{#if !data.success}
		<div class="rounded-lg border-2 border-border bg-card p-6 shadow-poster">
			<div class="flex flex-col gap-3 sm:flex-row sm:justify-center">
				<a
					href={resolve('/(public)/register', {})}
					class="inline-flex h-10 w-full items-center justify-center rounded-md bg-primary px-6 py-2 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90 focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 sm:w-auto"
				>
					{m['verifyPage.createNewAccount']()}
				</a>
				<a
					href={resolve('/(public)/login', {})}
					class="inline-flex h-10 w-full items-center justify-center rounded-md border border-input bg-background px-6 py-2 text-sm font-medium transition-colors hover:bg-accent hover:text-accent-foreground focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 sm:w-auto"
				>
					{m['verifyPage.backToLogin']()}
				</a>
			</div>
		</div>
	{/if}
</AuthBandLayout>
