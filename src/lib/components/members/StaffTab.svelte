<script lang="ts">
	import * as m from '$lib/paraglide/messages.js';
	import { createQuery, createMutation, useQueryClient } from '@tanstack/svelte-query';
	import {
		organizationadminmembersListStaff,
		organizationadminmembersRemoveStaff,
		organizationadminmembersUpdateStaffPermissions
	} from '$lib/api/generated/sdk.gen';
	import type {
		OrganizationStaffSchema,
		PermissionMap,
		OrganizationAdminDetailSchema
	} from '$lib/api/generated/types.gen';
	import { authStore } from '$lib/stores/auth.svelte';
	import { Input } from '$lib/components/ui/input';
	import { Search, UserCog, Loader2 } from '@lucide/svelte';
	import StaffCard from '$lib/components/members/StaffCard.svelte';
	import PermissionsEditor from '$lib/components/members/PermissionsEditor.svelte';
	import EmptyState from '$lib/components/common/EmptyState.svelte';
	import ConfirmDialog from '$lib/components/common/ConfirmDialog.svelte';
	import { createConfirm } from '$lib/components/common/confirm.svelte';

	interface Props {
		organization: OrganizationAdminDetailSchema;
		/** Platform flag `org_webhooks` (lets the permissions editor offer `manage_webhooks`). */
		webhooksEnabled?: boolean;
		isOwner: boolean;
	}

	const { organization, isOwner, webhooksEnabled = false }: Props = $props();

	const accessToken = $derived(authStore.accessToken);
	const queryClient = useQueryClient();

	// One confirm dialog for every row.
	const confirmation = createConfirm();

	function staffDisplayName(staff: OrganizationStaffSchema): string {
		return (
			staff.user.preferred_name ||
			(staff.user.first_name && staff.user.last_name
				? `${staff.user.first_name} ${staff.user.last_name}`
				: staff.user.first_name || staff.user.email || m['manageMemberModal.unknownUser']())
		);
	}

	async function handleRemoveStaff(staff: OrganizationStaffSchema): Promise<void> {
		const confirmed = await confirmation.ask({
			title: m['staffCard.removeTitle'](),
			message: m['staffCard.removeConfirm']({ name: staffDisplayName(staff) }),
			confirmLabel: m['confirmDialog.remove'](),
			destructive: true
		});
		if (confirmed) removeStaffMutation.mutate(staff);
	}

	// Search state
	let staffSearch = $state('');

	// Permissions editor state. Only the id is kept: the person is read from the
	// staff query, so a refetch reaches the open editor.
	let selectedStaffId = $state<string | null>(null);
	// Counts openings, so that a save only closes the editor that sent it.
	let editorSession = $state(0);

	// Fetch staff
	const staffQuery = createQuery(() => ({
		queryKey: ['organization', organization.slug, 'staff', staffSearch],
		queryFn: async () => {
			const response = await organizationadminmembersListStaff({
				path: { slug: organization.slug },
				query: { search: staffSearch || undefined, page_size: 100 },
				headers: { Authorization: `Bearer ${accessToken}` }
			});

			if (response.error) {
				throw new Error('Failed to fetch staff');
			}

			return response.data;
		},
		enabled: !!accessToken
	}));

	// Remove staff mutation
	const removeStaffMutation = createMutation(() => ({
		mutationFn: async (staff: OrganizationStaffSchema) => {
			const userId = staff.user.id;
			if (!userId) {
				throw new Error('User ID not found in staff data');
			}

			const response = await organizationadminmembersRemoveStaff({
				path: { slug: organization.slug, user_id: userId },
				headers: { Authorization: `Bearer ${accessToken}` }
			});

			if (response.error) {
				throw new Error(m['orgAdmin.members.errors.removeStaff']());
			}

			return response.data;
		},
		onSuccess: () => {
			queryClient.invalidateQueries({
				queryKey: ['organization', organization.slug, 'staff']
			});
		},
		onError: (error: Error) => {
			alert(m['orgAdmin.members.staffRemoveFailed']({ error: error.message }));
		}
	}));

	// Update staff permissions mutation
	const updatePermissionsMutation = createMutation(() => ({
		mutationFn: async ({
			staff,
			permissions
		}: {
			staff: OrganizationStaffSchema;
			permissions: PermissionMap;
			session: number;
		}) => {
			const userId = staff.user.id;
			if (!userId) {
				throw new Error('User ID not found in staff data');
			}

			const response = await organizationadminmembersUpdateStaffPermissions({
				path: { slug: organization.slug, user_id: userId },
				body: { default: permissions },
				headers: { Authorization: `Bearer ${accessToken}` }
			});

			if (response.error) {
				throw new Error(m['orgAdmin.members.errors.updatePermissions']());
			}

			return response.data;
		},
		onSuccess: async (_data, { session }) => {
			// Stay in "Saving..." until the list is fresh, so that a reopened editor
			// cannot show (and save back) the old permissions. A failed refetch
			// resolves too: the save itself succeeded.
			await queryClient.invalidateQueries({
				queryKey: ['organization', organization.slug, 'staff']
			});
			if (session === editorSession) selectedStaffId = null;
		},
		onError: (error: Error) => {
			alert(m['orgAdmin.members.staffPermissionsFailed']({ error: error.message }));
		}
	}));

	// Derived data
	const staff = $derived(staffQuery.data?.results || []);
	const selectedStaff = $derived(
		(selectedStaffId && staff.find((s) => s.user.id === selectedStaffId)) || null
	);

	// Handlers
	function handleEditPermissions(s: OrganizationStaffSchema) {
		editorSession += 1;
		selectedStaffId = s.user.id ?? null;
	}

	function handleSavePermissions(permissions: PermissionMap) {
		if (selectedStaff) {
			updatePermissionsMutation.mutate({
				staff: selectedStaff,
				permissions,
				session: editorSession
			});
		}
	}

	function handleClosePermissionsEditor() {
		selectedStaffId = null;
	}
</script>

<!-- Search -->
<div class="relative">
	<Search class="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
	<Input
		type="search"
		placeholder={m['orgAdmin.members.search.staff']()}
		bind:value={staffSearch}
		class="pl-10"
		aria-label={m['orgAdmin.members.search.staff']()}
	/>
</div>

<!-- Owner Notice -->
{#if isOwner}
	<div class="rounded-lg border border-info bg-info/10 p-3 sm:p-4">
		<p class="text-xs leading-relaxed text-foreground sm:text-sm">
			{m['orgAdmin.members.ownerNotice']()}
		</p>
	</div>
{/if}

<!-- Staff List -->
{#if staffQuery.isLoading}
	<div class="flex items-center justify-center py-12">
		<Loader2 class="h-8 w-8 animate-spin text-muted-foreground" />
	</div>
{:else if staffQuery.isError}
	<div class="rounded-lg border border-destructive/50 bg-destructive/10 p-4 text-center">
		<p class="text-sm text-destructive">{m['orgAdmin.members.errors.loadStaff']()}</p>
	</div>
{:else if staff.length === 0}
	<EmptyState
		icon={UserCog}
		title={m['orgAdmin.members.empty.staff.title']()}
		body={staffSearch
			? m['orgAdmin.members.empty.staff.withSearch']()
			: m['orgAdmin.members.empty.staff.noSearch']()}
	/>
{:else}
	<div class="grid grid-cols-1 gap-4 md:grid-cols-2">
		{#each staff as staffMember (staffMember.user.email)}
			<StaffCard
				staff={staffMember}
				canRemove={isOwner}
				canEditPermissions={isOwner}
				onRemove={handleRemoveStaff}
				onEditPermissions={handleEditPermissions}
				isRemoving={removeStaffMutation.isPending}
			/>
		{/each}
	</div>
{/if}

<!-- Permissions Editor Dialog -->
<PermissionsEditor
	staff={selectedStaff}
	open={selectedStaff !== null}
	onClose={handleClosePermissionsEditor}
	onSave={handleSavePermissions}
	isSaving={updatePermissionsMutation.isPending &&
		updatePermissionsMutation.variables?.session === editorSession}
	{webhooksEnabled}
/>

<ConfirmDialog {...confirmation.dialogProps} />
