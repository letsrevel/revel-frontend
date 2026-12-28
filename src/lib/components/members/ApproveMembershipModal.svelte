<script lang="ts">
	import * as m from '$lib/paraglide/messages.js';
	import type {
		OrganizationMembershipRequestAdminSchema,
		MembershipTierSchema
	} from '$lib/api/generated/types.gen';
	import { Dialog, DialogContent, DialogHeader, DialogTitle } from '$lib/components/ui/dialog';
	import { Button } from '$lib/components/ui/button';
	import { Label } from '$lib/components/ui/label';
	import { Select, SelectContent, SelectItem, SelectTrigger } from '$lib/components/ui/select';
	import { CheckCircle, Loader2 } from '@lucide/svelte';
	import SimilarBlacklistNames from './SimilarBlacklistNames.svelte';

	interface Props {
		request: OrganizationMembershipRequestAdminSchema | null;
		tiers: MembershipTierSchema[];
		open: boolean;
		onClose: () => void;
		onConfirm: (tierId: string) => void;
		isProcessing?: boolean;
	}

	const { request, tiers, open, onClose, onConfirm, isProcessing = false }: Props = $props();

	// Selected tier
	let selectedTierId = $state<string | null>(null);

	// A plan-bearing application is for one tier: the picker shows it, locked.
	const lockedTierId = $derived(request?.plan ? (request.tier?.id ?? null) : null);

	// Reset selection when modal opens with new request
	$effect(() => {
		if (open && request) {
			if (lockedTierId) {
				selectedTierId = lockedTierId;
				return;
			}
			// If there's only one tier, auto-select it
			if (tiers.length === 1 && tiers[0].id) {
				selectedTierId = tiers[0].id;
			} else {
				selectedTierId = null;
			}
		}
	});

	// Display name
	const displayName = $derived(
		request
			? request.user.preferred_name ||
					(request.user.first_name && request.user.last_name
						? `${request.user.first_name} ${request.user.last_name}`
						: request.user.first_name || request.user.email || m['staffCard.unknownUser']())
			: ''
	);

	function handleConfirm() {
		if (selectedTierId) {
			onConfirm(selectedTierId);
		}
	}

	function handleOpenChange(isOpen: boolean) {
		if (!isOpen && !isProcessing) {
			onClose();
		}
	}
</script>

<Dialog {open} onOpenChange={handleOpenChange}>
	<DialogContent class="max-h-[90vh] overflow-y-auto sm:max-w-[425px]">
		{#if request}
			<DialogHeader>
				<DialogTitle>{m['approveMembershipModal.title']()}</DialogTitle>
			</DialogHeader>

			<div class="space-y-4 py-4">
				<p class="text-sm text-muted-foreground">
					{#if request.plan?.payment_method === 'offline'}
						{m['approveMembershipModal.descriptionOffline']({ name: displayName })}
					{:else if request.plan?.payment_method === 'online'}
						{m['approveMembershipModal.descriptionOnline']({ name: displayName })}
					{:else}
						{m['approveMembershipModal.description']({ name: displayName })}
					{/if}
				</p>

				<SimilarBlacklistNames entries={request.similar_blacklist_entries} showHint />

				<!-- Tier Selection -->
				<div class="space-y-2">
					<Label for="tier">{m['approveMembershipModal.tierLabel']()}</Label>
					<Select
						type="single"
						value={selectedTierId || 'none'}
						onValueChange={(value) => {
							selectedTierId = value === 'none' ? null : value;
						}}
						disabled={isProcessing || !!lockedTierId}
					>
						<SelectTrigger id="tier" aria-label={m['approveMembershipModal.tierLabel']()}>
							{selectedTierId
								? tiers.find((t) => t.id === selectedTierId)?.name ||
									(lockedTierId === selectedTierId ? request?.tier?.name : null) ||
									m['approveMembershipModal.selectTier']()
								: m['approveMembershipModal.selectTier']()}
						</SelectTrigger>
						<SelectContent>
							<SelectItem value="none" disabled>
								{m['approveMembershipModal.selectTier']()}
							</SelectItem>
							{#each tiers as tier (tier.id ?? tier.name)}
								{#if tier.id}
									<SelectItem value={tier.id}>
										{tier.name}
										{#if tier.description}
											<span class="ml-2 text-xs text-muted-foreground">
												- {tier.description}
											</span>
										{/if}
									</SelectItem>
								{/if}
							{/each}
						</SelectContent>
					</Select>
					<p class="text-xs text-muted-foreground">
						{m['approveMembershipModal.tierHelp']()}
					</p>
				</div>
			</div>

			<!-- Actions -->
			<div class="flex flex-wrap justify-end gap-2">
				<Button variant="outline" onclick={onClose} disabled={isProcessing}>
					{m['approveMembershipModal.cancel']()}
				</Button>
				<Button
					onclick={handleConfirm}
					disabled={!selectedTierId || isProcessing}
					class="bg-success text-success-foreground hover:bg-success/90"
				>
					{#if isProcessing}
						<Loader2 class="mr-2 h-4 w-4 animate-spin" />
					{:else}
						<CheckCircle class="mr-2 h-4 w-4" />
					{/if}
					{m['approveMembershipModal.approve']()}
				</Button>
			</div>
		{/if}
	</DialogContent>
</Dialog>
