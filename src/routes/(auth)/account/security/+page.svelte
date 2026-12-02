<script lang="ts">
	import * as m from '$lib/paraglide/messages.js';
	import { page as appPage } from '$app/state';
	import { brandName } from '$lib/seo/tenant';
	import { CheckCircle, Key, Mail } from '@lucide/svelte';
	import { toast } from 'svelte-sonner';
	import TwoFactorCard from './two-factor-card.svelte';
	import EmailChangeCard from './email-change-card.svelte';
	import LinkedIdentitiesCard from './linked-identities-card.svelte';
	import type { PageData, ActionData } from './$types';
	import { accountResetPasswordRequest } from '$lib/api/generated';
	import PageHeader from '$lib/components/common/PageHeader.svelte';
	import SectionHeader from '$lib/components/common/SectionHeader.svelte';
	import { authStore } from '$lib/stores/auth.svelte';

	interface Props {
		data: PageData;
		form: ActionData;
	}

	const { data, form }: Props = $props();
	const totpActive = $derived(data.totpActive);

	// Password change state
	let showPasswordChangeFlow = $state(false);
	let isRequestingPasswordReset = $state(false);
	let passwordResetRequested = $state(false);

	// Request password reset
	async function handlePasswordResetRequest() {
		if (!data.user?.email || isRequestingPasswordReset) return;

		isRequestingPasswordReset = true;
		passwordResetRequested = false;

		try {
			await accountResetPasswordRequest({
				body: { email: data.user.email }
			});
			passwordResetRequested = true;
			toast.success(m['accountSecurityPage.toast_passwordResetSent']());
		} catch (error) {
			console.error('Failed to request password reset:', error);
			toast.error(m['accountSecurityPage.toast_passwordResetFailed']());
		} finally {
			isRequestingPasswordReset = false;
		}
	}

	// Cancel password change flow
	function cancelPasswordChange() {
		showPasswordChangeFlow = false;
		passwordResetRequested = false;
	}
</script>

<svelte:head>
	<title>{m['accountSecurityPage.pageTitle']()} - {brandName(appPage.data.tenant)}</title>
</svelte:head>

<div>
	<PageHeader
		kicker={m['myInvoices.account']()}
		title={m['accountSecurityPage.title']()}
		subtitle={m['accountSecurityPage.subtitle']()}
		class="mb-8"
	/>

	<TwoFactorCard {totpActive} {form} />
	<EmailChangeCard user={data.user} {form} />

	{#if authStore.accessToken}
		<LinkedIdentitiesCard authToken={authStore.accessToken} />
	{/if}

	<!-- Password Change Section -->
	<div class="mt-6 rounded-lg border bg-card p-6">
		<div class="flex items-start gap-4">
			<div
				class="flex h-12 w-12 items-center justify-center rounded-full bg-primary/10 text-primary"
			>
				<Key class="h-6 w-6" aria-hidden="true" />
			</div>

			<div class="flex-1">
				<SectionHeader title={m['accountSecurityPage.passwordChange']()} class="flex-1" />
				<p class="mt-1 text-sm text-muted-foreground">
					{m['accountSecurityPage.passwordChangeDescription']()}
				</p>

				<!-- Change Password Button (when not in flow) -->
				{#if !showPasswordChangeFlow}
					<div class="mt-6">
						<button
							type="button"
							class="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90 focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2"
							onclick={() => {
								showPasswordChangeFlow = true;
							}}
						>
							{m['accountSecurityPage.changePasswordButton']()}
						</button>
					</div>
				{/if}

				<!-- Password Change Flow -->
				{#if showPasswordChangeFlow}
					<div class="mt-6 rounded-lg border bg-muted/50 p-6">
						<h3 class="font-bold">{m['accountSecurityPage.requestPasswordResetTitle']()}</h3>
						<p class="mt-2 text-sm text-muted-foreground">
							{m['accountSecurityPage.requestPasswordResetDescription']()}
						</p>

						{#if !passwordResetRequested}
							<!-- Composited tint mirrors ToneTile's audited info pair (>=3:1 vs
							     background/card); body copy stays on --foreground. -->
							<div
								class="mt-4 flex items-center gap-2 rounded-md border border-info/30 bg-info/10 p-3"
							>
								<Mail class="h-5 w-5 flex-shrink-0 text-info" aria-hidden="true" />
								<p class="text-sm text-foreground">
									{m['accountSecurityPage.emailWillBeSent']({ email: data.user?.email || '' })}
								</p>
							</div>

							<div class="mt-6 flex gap-3">
								<button
									type="button"
									onclick={handlePasswordResetRequest}
									disabled={isRequestingPasswordReset}
									class="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90 focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 disabled:opacity-50"
								>
									{isRequestingPasswordReset
										? m['accountSecurityPage.sendingResetLink']()
										: m['accountSecurityPage.sendResetLink']()}
								</button>
								<button
									type="button"
									onclick={cancelPasswordChange}
									class="rounded-md border px-4 py-2 text-sm font-medium transition-colors hover:bg-accent focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2"
								>
									{m['accountSecurityPage.cancel']()}
								</button>
							</div>
						{:else}
							<!-- Composited tint mirrors ToneTile's audited success pair (>=3:1
							     vs background/card); body copy stays on --foreground. -->
							<div class="mt-4 rounded-md border border-success/30 bg-success/10 p-4">
								<div class="flex items-center gap-2">
									<CheckCircle class="h-5 w-5 text-success" aria-hidden="true" />
									<div class="flex-1">
										<p class="text-sm font-medium text-foreground">
											{m['accountSecurityPage.resetLinkSent']()}
										</p>
										<p class="mt-1 text-xs text-muted-foreground">
											{m['accountSecurityPage.checkEmailInbox']()}
										</p>
									</div>
								</div>
							</div>

							<div class="mt-6">
								<button
									type="button"
									onclick={cancelPasswordChange}
									class="rounded-md border px-4 py-2 text-sm font-medium transition-colors hover:bg-accent focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2"
								>
									{m['accountSecurityPage.close']()}
								</button>
							</div>
						{/if}
					</div>
				{/if}
			</div>
		</div>
	</div>

	<!-- Additional Security Tips -->
	<div class="mt-6 rounded-lg border bg-muted/50 p-6">
		<SectionHeader title={m['accountSecurityPage.securityTips']()} level={3} />
		<ul class="mt-3 space-y-2 text-sm text-muted-foreground">
			<li class="flex gap-2">
				<CheckCircle class="h-5 w-5 flex-shrink-0 text-success" aria-hidden="true" />
				<span>{m['accountSecurityPage.tip1']()}</span>
			</li>
			<li class="flex gap-2">
				<CheckCircle class="h-5 w-5 flex-shrink-0 text-success" aria-hidden="true" />
				<span>{m['accountSecurityPage.tip2']()}</span>
			</li>
			<li class="flex gap-2">
				<CheckCircle class="h-5 w-5 flex-shrink-0 text-success" aria-hidden="true" />
				<span>{m['accountSecurityPage.tip3']()}</span>
			</li>
			<li class="flex gap-2">
				<CheckCircle class="h-5 w-5 flex-shrink-0 text-success" aria-hidden="true" />
				<span>{m['accountSecurityPage.tip4']()}</span>
			</li>
		</ul>
	</div>
</div>
