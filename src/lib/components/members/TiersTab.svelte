<script lang="ts">
	import { resolve } from '$app/paths';
	import { membershipTiersKeys } from '$lib/queries/membership-tiers';
	import * as m from '$lib/paraglide/messages.js';
	import { createMutation, createQuery, useQueryClient } from '@tanstack/svelte-query';
	import {
		organizationadminmembersCreateMembershipTier,
		organizationadminmembersUpdateMembershipTier,
		organizationadminmembersDeleteMembershipTier,
		organizationadminmembersReorderMembershipTiers,
		organizationadminsubscriptionsListPlans
	} from '$lib/api/generated/sdk.gen';
	import type {
		MembershipTierAdminSchema,
		OrganizationAdminDetailSchema,
		OrganizationMemberSchema,
		OrganizationQuestionnaireInListSchema,
		PlanSchema
	} from '$lib/api/generated/types.gen';
	import { authStore } from '$lib/stores/auth.svelte';
	import { backendMessage } from '$lib/utils/api-error-detail';
	import { reorderByIds, swapAndCollectIds } from '$lib/utils/reorder';
	import { Button } from '$lib/components/ui/button';
	import { Dialog, DialogContent, DialogHeader, DialogTitle } from '$lib/components/ui/dialog';
	import { Shield, Plus, Pencil, Trash2, Loader2, ArrowUp, ArrowDown } from '@lucide/svelte';
	import TierFormModal, {
		type TierFormPayload
	} from '$lib/components/members/TierFormModal.svelte';
	import PlansList from '$lib/components/members/PlansList.svelte';
	import { toast } from 'svelte-sonner';
	import EmptyState from '$lib/components/common/EmptyState.svelte';
	import StatusBadge from '$lib/components/common/StatusBadge.svelte';

	interface Props {
		organization: OrganizationAdminDetailSchema;
		tiers: MembershipTierAdminSchema[];
		members: OrganizationMemberSchema[];
		isLoading: boolean;
		isError: boolean;
		canManageSubscriptions?: boolean;
		membershipQuestionnaires: OrganizationQuestionnaireInListSchema[];
		orgDefaultRequiresApproval: boolean;
		orgAcceptsRequests: boolean;
		orgDefaultQuestionnaireId: string | null;
	}

	const {
		organization,
		tiers,
		members,
		isLoading,
		isError,
		canManageSubscriptions = false,
		membershipQuestionnaires,
		orgDefaultRequiresApproval,
		orgAcceptsRequests,
		orgDefaultQuestionnaireId
	}: Props = $props();

	const accessToken = $derived(authStore.accessToken);
	const queryClient = useQueryClient();

	// Tier management state
	let tierToEdit = $state<MembershipTierAdminSchema | null>(null);
	let tierFormOpen = $state(false);
	let tierToDelete = $state<MembershipTierAdminSchema | null>(null);
	let deleteConfirmOpen = $state(false);

	// Create tier mutation
	const createTierMutation = createMutation(() => ({
		mutationFn: async (payload: TierFormPayload) => {
			const response = await organizationadminmembersCreateMembershipTier({
				path: { slug: organization.slug },
				body: {
					...(payload.kind ? { kind: payload.kind } : {}),
					name: payload.name,
					description: payload.description,
					membership_questionnaire_id: payload.membership_questionnaire_id,
					requires_membership_approval: payload.requires_membership_approval
				},
				headers: { Authorization: `Bearer ${accessToken}` }
			});

			// Surface the backend's own reason: setting `requires_membership_approval` /
			// `membership_questionnaire` on a tier that already has live plans is now a
			// 400 with a translated `detail` naming that conflict. A hardcoded string
			// would leave the organizer with a refusal and no way to act on it.
			if (response.error) {
				throw new Error(backendMessage(response.error) || m['common.errors_tryAgain']());
			}

			return response.data;
		},
		onSuccess: () => {
			queryClient.invalidateQueries({
				queryKey: membershipTiersKeys.all(organization.slug)
			});
		},
		onError: (error: Error) => {
			toast.error(m['orgAdmin.members.tiers.createFailed']({ detail: error.message }));
		}
	}));

	// Update tier mutation
	const updateTierMutation = createMutation(() => ({
		mutationFn: async ({ tierId, payload }: { tierId: string; payload: TierFormPayload }) => {
			const response = await organizationadminmembersUpdateMembershipTier({
				path: { slug: organization.slug, tier_id: tierId },
				body: {
					name: payload.name,
					description: payload.description,
					membership_questionnaire_id: payload.membership_questionnaire_id,
					requires_membership_approval: payload.requires_membership_approval
				},
				headers: { Authorization: `Bearer ${accessToken}` }
			});

			if (response.error) {
				throw new Error(backendMessage(response.error) || m['common.errors_tryAgain']());
			}

			return response.data;
		},
		onSuccess: () => {
			queryClient.invalidateQueries({
				queryKey: membershipTiersKeys.all(organization.slug)
			});
			queryClient.invalidateQueries({
				queryKey: ['organization', organization.slug, 'members']
			});
		},
		onError: (error: Error) => {
			toast.error(m['orgAdmin.members.tiers.updateFailed']({ detail: error.message }));
		}
	}));

	// `MembershipSubscriptionPlan.tier` is `on_delete=CASCADE`, and the tier-delete
	// 409 only fires for PROTECTed applications/subscriptions — so a tier whose plans
	// have no subscribers takes those plans down with it, silently. Shares the query
	// key `PlansList` already populates for every tier card on this page, so the
	// confirm dialog reads the same (usually cached) list rather than guessing.
	const deletingTierPlansQuery = createQuery(() => ({
		queryKey: ['organization', organization.slug, 'tier', tierToDelete?.id ?? '', 'plans'],
		queryFn: async () => {
			const response = await organizationadminsubscriptionsListPlans({
				path: { slug: organization.slug, tier_id: tierToDelete?.id ?? '' },
				headers: { Authorization: `Bearer ${accessToken}` }
			});
			if (response.error) throw new Error(m['orgAdmin.members.errors.loadTiers']());
			return response.data as PlanSchema[];
		},
		enabled: deleteConfirmOpen && canManageSubscriptions && !!tierToDelete?.id && !!accessToken
	}));

	const deletingTierHasPlans = $derived((deletingTierPlansQuery.data ?? []).length > 0);

	// Delete tier mutation
	const deleteTierMutation = createMutation(() => ({
		mutationFn: async (tierId: string) => {
			const response = await organizationadminmembersDeleteMembershipTier({
				path: { slug: organization.slug, tier_id: tierId },
				headers: { Authorization: `Bearer ${accessToken}` }
			});

			// A 409 carries the backend's own already-translated sentence explaining
			// which application or subscription still references the tier.
			if (response.error) {
				throw new Error(
					backendMessage(response.error) || m['orgAdmin.members.tiers.deleteFailed']()
				);
			}

			return response.data;
		},
		onSuccess: () => {
			queryClient.invalidateQueries({
				queryKey: membershipTiersKeys.all(organization.slug)
			});
			queryClient.invalidateQueries({
				queryKey: ['organization', organization.slug, 'members']
			});
		},
		onError: (error: Error) => {
			toast.error(error.message);
		}
	}));

	// --- Tier reordering via up/down buttons ---
	const tiersQueryKey = $derived(membershipTiersKeys.all(organization.slug));
	// `all` is a prefix of the standard-only key, so this also refreshes the pickers.

	function invalidateTierQueries() {
		queryClient.invalidateQueries({ queryKey: tiersQueryKey });
	}

	const reorderMutation = createMutation<unknown, unknown, string[]>(() => ({
		mutationFn: async (tierIds: string[]) => {
			const response = await organizationadminmembersReorderMembershipTiers({
				path: { slug: organization.slug },
				body: { tier_ids: tierIds },
				headers: { Authorization: `Bearer ${accessToken}` }
			});
			// The generated client does not throw on HTTP errors (ThrowOnError = false),
			// so surface a structured API error explicitly to trigger onError.
			if (response.error) {
				throw new Error(m['orgAdmin.members.tiers.reorderFailed']());
			}
			return response.data;
		},
		// Snapshot the true previous order FIRST, then apply the optimistic reorder — so a
		// failed request rolls back to the real original, not an already-swapped copy.
		onMutate: async (tierIds: string[]) => {
			await queryClient.cancelQueries({ queryKey: tiersQueryKey });
			const previousData = queryClient.getQueryData<MembershipTierAdminSchema[]>(tiersQueryKey);
			if (previousData) {
				queryClient.setQueryData(tiersQueryKey, reorderByIds(previousData, tierIds));
			}
			return { previousData };
		},
		onSuccess: () => {
			invalidateTierQueries();
		},
		onError: (_err, _vars, context) => {
			toast.error(m['orgAdmin.members.tiers.reorderFailed']());
			const ctx = context as { previousData?: MembershipTierAdminSchema[] } | undefined;
			if (ctx?.previousData !== undefined) {
				queryClient.setQueryData(tiersQueryKey, ctx.previousData);
			}
			invalidateTierQueries();
		}
	}));

	function handleMoveTier(index: number, direction: 'up' | 'down') {
		const swapIndex = direction === 'up' ? index - 1 : index + 1;
		if (swapIndex < 0 || swapIndex >= tiers.length) return;

		// Swap whole tiers, then collect ids in the new order (bails on a null id).
		const tierIds = swapAndCollectIds(tiers, index, swapIndex);
		if (!tierIds) return;

		reorderMutation.mutate(tierIds);
	}

	// Handlers
	function handleCreateTier() {
		tierToEdit = null;
		tierFormOpen = true;
	}

	function handleEditTier(tier: MembershipTierAdminSchema) {
		tierToEdit = tier;
		tierFormOpen = true;
	}

	function handleCloseTierForm() {
		if (!createTierMutation.isPending && !updateTierMutation.isPending) {
			tierFormOpen = false;
			tierToEdit = null;
		}
	}

	function handleSaveTier(payload: TierFormPayload) {
		if (tierToEdit && tierToEdit.id) {
			updateTierMutation.mutate(
				{ tierId: tierToEdit.id, payload },
				{
					onSuccess: () => {
						tierFormOpen = false;
						tierToEdit = null;
					}
				}
			);
		} else {
			createTierMutation.mutate(payload, {
				onSuccess: () => {
					tierFormOpen = false;
				}
			});
		}
	}

	function handleDeleteTierClick(tier: MembershipTierAdminSchema) {
		tierToDelete = tier;
		deleteConfirmOpen = true;
	}

	function handleConfirmDelete() {
		if (tierToDelete && tierToDelete.id) {
			deleteTierMutation.mutate(tierToDelete.id, {
				onSuccess: () => {
					deleteConfirmOpen = false;
					tierToDelete = null;
				}
			});
		}
	}

	function handleCancelDelete() {
		if (!deleteTierMutation.isPending) {
			deleteConfirmOpen = false;
			tierToDelete = null;
		}
	}
</script>

<!-- Header with Create Button -->
<div class="flex items-center justify-between">
	<p class="text-sm text-muted-foreground">
		{m['orgAdmin.members.tiers.description']()}
	</p>
	<Button size="sm" onclick={handleCreateTier}>
		<Plus class="mr-2 h-4 w-4" />
		{m['orgAdmin.members.tiers.create']()}
	</Button>
</div>

<p class="text-sm">
	<a
		class="inline-flex min-h-[44px] items-center rounded-sm underline underline-offset-2 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
		href={resolve('/(auth)/org/[slug]/admin/guides/verein-day-membership', {
			slug: organization.slug
		})}
	>
		{m['verein.guide.tiersLink']()}
	</a>
</p>

<!-- Tiers List -->
{#if isLoading}
	<div class="flex items-center justify-center py-12">
		<Loader2 class="h-8 w-8 animate-spin text-muted-foreground" />
	</div>
{:else if isError}
	<div class="rounded-lg border border-destructive/50 bg-destructive/10 p-4 text-center">
		<p class="text-sm text-destructive">{m['orgAdmin.members.errors.loadTiers']()}</p>
	</div>
{:else if tiers.length === 0}
	<EmptyState
		icon={Shield}
		title={m['orgAdmin.members.empty.tiers.title']()}
		body={m['orgAdmin.members.empty.tiers.description']()}
	/>
{:else}
	<div class="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
		{#each tiers as tier, index (tier.id)}
			{@const memberCount = members.filter((mb) => mb.tier?.id === tier.id).length}
			<div class="rounded-lg border border-border bg-card p-4 shadow-sm">
				<div class="flex items-start justify-between gap-2">
					<div class="min-w-0 flex-1">
						<h3 class="truncate font-bold text-foreground">
							{tier.name}
						</h3>
						{#if tier.kind === 'temporary'}
							<StatusBadge
								tone="info"
								size="sm"
								label={m['tierKind.dayMembershipBadge']()}
								class="mt-1 w-fit"
							/>
						{/if}
						{#if tier.description}
							<p class="mt-2 text-sm text-muted-foreground">
								{tier.description}
							</p>
						{/if}
						<p class="mt-2 text-xs text-muted-foreground">
							{m['orgAdmin.members.tiers.memberCount']({
								count: memberCount
							})}
						</p>
					</div>
					<div class="flex shrink-0 gap-1">
						{#if tiers.length >= 2}
							<Button
								variant="ghost"
								size="icon"
								class="h-8 w-8"
								onclick={() => handleMoveTier(index, 'up')}
								disabled={index === 0 || reorderMutation.isPending}
								aria-label={m['orgAdmin.members.tiers.moveUpAriaLabel']({ name: tier.name })}
							>
								<ArrowUp class="h-4 w-4" />
							</Button>
							<Button
								variant="ghost"
								size="icon"
								class="h-8 w-8"
								onclick={() => handleMoveTier(index, 'down')}
								disabled={index === tiers.length - 1 || reorderMutation.isPending}
								aria-label={m['orgAdmin.members.tiers.moveDownAriaLabel']({ name: tier.name })}
							>
								<ArrowDown class="h-4 w-4" />
							</Button>
						{/if}
						<Button
							variant="ghost"
							size="icon"
							class="h-8 w-8"
							onclick={() => handleEditTier(tier)}
							aria-label={m['orgAdmin.members.tiers.editAriaLabel']({ name: tier.name })}
						>
							<Pencil class="h-4 w-4" />
						</Button>
						<Button
							variant="ghost"
							size="icon"
							class="h-8 w-8 text-destructive"
							onclick={() => handleDeleteTierClick(tier)}
							aria-label={m['orgAdmin.members.tiers.deleteAriaLabel']({ name: tier.name })}
						>
							<Trash2 class="h-4 w-4" />
						</Button>
					</div>
				</div>
				{#if canManageSubscriptions && tier.kind === 'standard'}
					<div class="mt-3 border-t pt-3">
						<PlansList {organization} {tier} />
					</div>
				{/if}
			</div>
		{/each}
	</div>
{/if}

<!-- Tier Form Modal -->
<TierFormModal
	tier={tierToEdit}
	open={tierFormOpen}
	onClose={handleCloseTierForm}
	onSave={handleSaveTier}
	isSaving={createTierMutation.isPending || updateTierMutation.isPending}
	{membershipQuestionnaires}
	{orgDefaultRequiresApproval}
	{orgAcceptsRequests}
	{orgDefaultQuestionnaireId}
	questionnairesHref={resolve('/(auth)/org/[slug]/admin/questionnaires', {
		slug: organization.slug
	})}
/>

<!-- Delete Tier Confirmation Dialog -->
{#if tierToDelete}
	<Dialog
		open={deleteConfirmOpen}
		onOpenChange={(open) => {
			if (!open) handleCancelDelete();
		}}
	>
		<DialogContent class="max-h-[90vh] overflow-y-auto sm:max-w-[425px]">
			<DialogHeader>
				<DialogTitle>{m['tierDelete.title']()}</DialogTitle>
			</DialogHeader>
			<div class="space-y-4 py-4">
				<div class="flex gap-3 rounded-lg border border-destructive/50 bg-destructive/10 p-4">
					<div class="shrink-0">
						<svg
							class="h-5 w-5 text-destructive"
							fill="none"
							stroke="currentColor"
							viewBox="0 0 24 24"
							aria-hidden="true"
						>
							<path
								stroke-linecap="round"
								stroke-linejoin="round"
								stroke-width="2"
								d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"
							/>
						</svg>
					</div>
					<div class="flex-1 space-y-2">
						<p class="text-sm font-medium text-foreground">
							{m['tierDelete.confirmMessage']({ name: tierToDelete.name })}
						</p>
						<p class="text-sm text-muted-foreground">
							{m['tierDelete.consequence']()}
						</p>
						{#if deletingTierHasPlans}
							<p class="text-sm text-muted-foreground">
								{m['tierDelete.plansCascade']()}
							</p>
						{/if}
					</div>
				</div>
				<div class="flex justify-end gap-2">
					<Button
						variant="outline"
						onclick={handleCancelDelete}
						disabled={deleteTierMutation.isPending}
					>
						{m['tierDelete.cancel']()}
					</Button>
					<Button
						variant="destructive"
						onclick={handleConfirmDelete}
						disabled={deleteTierMutation.isPending}
					>
						{#if deleteTierMutation.isPending}
							<Loader2 class="mr-2 h-4 w-4 animate-spin" />
						{/if}
						{m['tierDelete.confirm']()}
					</Button>
				</div>
			</div>
		</DialogContent>
	</Dialog>
{/if}
