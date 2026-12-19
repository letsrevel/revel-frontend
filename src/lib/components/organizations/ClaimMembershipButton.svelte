<script lang="ts">
	import * as m from '$lib/paraglide/messages.js';
	import { loginHref } from '$lib/utils/safe-redirect';
	import { Button } from '$lib/components/ui/button';
	import { authStore } from '$lib/stores/auth.svelte';
	import { organizationClaimInvitation } from '$lib/api/generated/sdk.gen';
	import { Loader2, Check, LogIn } from '@lucide/svelte';
	import { toast } from 'svelte-sonner';
	import { goto } from '$app/navigation';
	import type { OrganizationTokenPreviewSchema } from '$lib/api/generated/types.gen';
	import { backendMessage } from '$lib/utils/api-error-detail';
	import MembershipProfileStep from '$lib/components/organization/membership/MembershipProfileStep.svelte';
	import {
		isMembershipProfileBlock,
		type MembershipProfileBlock
	} from '$lib/utils/membership-profile';

	interface Props {
		tokenId: string;
		tokenDetails?: OrganizationTokenPreviewSchema | null;
		class?: string;
		onSuccess?: () => void;
	}

	const { tokenId, tokenDetails, class: className, onSuccess }: Props = $props();

	const isAuthenticated = $derived(!!authStore.accessToken);
	const accessToken = $derived(authStore.accessToken);

	let isLoading = $state(false);
	let showSuccess = $state(false);
	// The organization asks for a complete profile before the join (#1455).
	let profileBlock = $state<MembershipProfileBlock | null>(null);

	async function handleClaim() {
		if (!isAuthenticated) {
			const currentUrl = window.location.pathname + window.location.search;
			// eslint-disable-next-line svelte/no-navigation-without-resolve -- loginHref() wraps resolve(); it only appends the query
			goto(loginHref(currentUrl));
			return;
		}

		isLoading = true;
		profileBlock = null;

		try {
			const response = await organizationClaimInvitation({
				path: { token: tokenId },
				headers: { Authorization: `Bearer ${accessToken}` }
			});

			if (isMembershipProfileBlock(response.error)) {
				profileBlock = response.error;
				return;
			}

			if (response.error) {
				// One of only two endpoints in the codebase that genuinely answer 400
				// with `ResponseMessage` (`{message}`) — everywhere else that
				// declaration was a lie and `.message` was undefined at runtime
				// (backend #824). Its 404 is `{detail}`, so `backendMessage` probes
				// both rather than picking one and dropping the other.
				throw new Error(
					backendMessage(response.error) ?? m['claimMembershipButton.error_failedToClaim']()
				);
			}

			showSuccess = true;
			toast.success(m['claimMembershipButton.successClaimed']());

			onSuccess?.();

			setTimeout(() => {
				window.location.reload();
			}, 1000);
		} catch (err) {
			console.error('Failed to claim membership:', err);
			toast.error(
				(err instanceof Error && err.message) || m['claimMembershipButton.error_failedToClaim']()
			);
		} finally {
			isLoading = false;
		}
	}

	const buttonText = $derived.by(() => {
		if (showSuccess) return m['claimMembershipButton.claimed']();
		if (!isAuthenticated) return m['claimMembershipButton.loginToClaim']();
		return m['claimMembershipButton.claimMembership']();
	});

	const grantsMembership = $derived(tokenDetails?.grants_membership ?? true);
</script>

{#if grantsMembership && profileBlock}
	<MembershipProfileStep
		organizationName={tokenDetails?.organization_name ?? ''}
		missingFields={profileBlock.missing_profile_fields}
		returnPath={window.location.pathname + window.location.search}
		headingLevel={3}
		autofocus
		class="w-full max-w-md"
	/>
{:else if grantsMembership}
	<Button
		variant="default"
		disabled={isLoading || showSuccess}
		onclick={handleClaim}
		class={className}
	>
		{#if isLoading}
			<Loader2 class="h-5 w-5 animate-spin" aria-hidden="true" />
		{:else if showSuccess}
			<Check class="h-5 w-5" aria-hidden="true" />
		{:else if !isAuthenticated}
			<LogIn class="h-5 w-5" aria-hidden="true" />
		{/if}
		<span>{buttonText}</span>
	</Button>
{/if}
